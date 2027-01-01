const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const useSSL =
  process.env.DATABASE_SSL === 'true' ||
  (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'false');
const databaseSslCa = process.env.DATABASE_SSL_CA_BASE64
  ? Buffer.from(process.env.DATABASE_SSL_CA_BASE64, 'base64').toString('utf8')
  : process.env.DATABASE_SSL_CA || undefined;

// Support DATABASE_URL or individual PG_* environment variables with sensible defaults for local dev
const connectionString = process.env.DATABASE_URL || (() => {
  const host = process.env.PGHOST || 'localhost';
  const port = process.env.PGPORT || 5432;
  const database = process.env.PGDATABASE || process.env.POSTGRES_DB || 'formulavest';
  const user = process.env.PGUSER || process.env.POSTGRES_USER || 'postgres';
  const password = process.env.PGPASSWORD || process.env.POSTGRES_PASSWORD || 'postgres';
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
})();

// Supabase projects have a finite connection budget; keep a small application
// pool by default when using its pooler, while preserving local defaults.
const isSupabase = /supabase\.(co|com)|pooler\.supabase\.com/i.test(connectionString);
const poolMax = Number(process.env.DB_POOL_MAX) || (isSupabase ? 5 : 20);

const db = new Pool({
  connectionString,
  ssl: useSSL
    ? {
        ca: databaseSslCa,
        rejectUnauthorized: true
      }
    : false,
  max: poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

// helpful startup log (do not print password)
try {
  const urlForLog = new URL(connectionString);
  console.log(`Connecting to Postgres host=${urlForLog.hostname} db=${urlForLog.pathname.replace('/', '')}`);
} catch (_) {
  // ignore
}

async function initDB() {
  try {
    await db.query('SELECT 1');
  } catch (err) {
    console.warn('PostgreSQL indisponível:', err.message);
    return false;
  }

  if (process.env.DB_AUTO_MIGRATE !== 'true') {
    const migrationsDir = path.join(__dirname, '..', 'migrations');
    const expectedMigrations = fs.readdirSync(migrationsDir)
      .filter(file => /^\d+_.+\.sql$/.test(file))
      .sort();
    const appliedResult = await db.query('SELECT filename FROM schema_migrations');
    const appliedMigrations = new Set(appliedResult.rows.map(row => row.filename));
    const pendingMigrations = expectedMigrations.filter(file => !appliedMigrations.has(file));

    if (pendingMigrations.length) {
      throw new Error(`Migrations pendentes: ${pendingMigrations.join(', ')}. Execute npm run db:migrate antes de iniciar a aplicação.`);
    }
    return true;
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS usuarios(
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      senha TEXT NOT NULL,
      verificado BOOLEAN DEFAULT FALSE,
      codigo_verificacao TEXT,
      xp INTEGER DEFAULT 0,
      nivel INTEGER DEFAULT 1,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS refresh_tokens(
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS foto TEXT
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS banido BOOLEAN DEFAULT FALSE
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS provas_ativas(
      id SERIAL PRIMARY KEY,
      usuario_id INTEGER REFERENCES usuarios(id),
      questoes JSONB NOT NULL,
      finalizada BOOLEAN DEFAULT FALSE,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS study_progress (
      usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
      progress JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS exam_generation_jobs (
      id UUID PRIMARY KEY,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL CHECK (tipo IN ('enem', 'provao')),
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'completed', 'failed')),
      progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 90),
      prova_id INTEGER REFERENCES provas_ativas(id) ON DELETE SET NULL,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_exam_generation_jobs_status_created
    ON exam_generation_jobs(status, created_at)
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_exam_generation_jobs_user_created
    ON exam_generation_jobs(usuario_id, created_at DESC)
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_generation_jobs_one_active_per_user
    ON exam_generation_jobs(usuario_id)
    WHERE status IN ('queued', 'running')
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS verificado BOOLEAN DEFAULT FALSE
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS codigo_verificacao TEXT
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS codigo_verificacao_expira TIMESTAMP
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS provas(
      id SERIAL PRIMARY KEY,
      usuario_id INTEGER REFERENCES usuarios(id),
      acertos INTEGER,
      total INTEGER,
      percentual REAL,
      questoes JSONB,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS login_codigo TEXT
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS reset_token TEXT
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS reset_expira TIMESTAMP
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS empresas(
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS escolas(
      id SERIAL PRIMARY KEY,
      empresa_id INTEGER
        REFERENCES empresas(id)
        ON DELETE CASCADE,
      nome TEXT NOT NULL
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS periodos(
      id SERIAL PRIMARY KEY,
      escola_id INTEGER
        REFERENCES escolas(id)
        ON DELETE CASCADE,
      nome TEXT NOT NULL
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS salas(
      id SERIAL PRIMARY KEY,
      periodo_id INTEGER
        REFERENCES periodos(id)
        ON DELETE CASCADE,
      nome TEXT NOT NULL
    )
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS empresa_id INTEGER
    REFERENCES empresas(id)
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS escola_id INTEGER
    REFERENCES escolas(id)
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS periodo_id INTEGER
    REFERENCES periodos(id)
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS sala_id INTEGER
    REFERENCES salas(id)
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS last_active TIMESTAMP
  `);

  await db.query(`
    ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS role TEXT
    DEFAULT 'aluno'
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS conquistas_historico(
      id SERIAL PRIMARY KEY,
      usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      chave TEXT NOT NULL,
      titulo TEXT NOT NULL,
      descricao TEXT NOT NULL,
      meta JSONB DEFAULT '{}',
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    DELETE FROM conquistas_historico a
    USING conquistas_historico b
    WHERE a.usuario_id = b.usuario_id
      AND a.chave = b.chave
      AND a.id > b.id
  `);

  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_conquistas_usuario_chave
    ON conquistas_historico(usuario_id, chave)
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS professor_salas(
      id SERIAL PRIMARY KEY,
      professor_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      sala_id INTEGER REFERENCES salas(id) ON DELETE CASCADE,
      UNIQUE(professor_id, sala_id)
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS redacoes(
      id SERIAL PRIMARY KEY,
      usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      tema TEXT NOT NULL,
      texto TEXT NOT NULL,
      resultado JSONB NOT NULL,
      nota_total INTEGER,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS provas_professor(
      id SERIAL PRIMARY KEY,
      professor_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      escola_id INTEGER REFERENCES escolas(id),
      sala_id INTEGER REFERENCES salas(id),
      titulo TEXT NOT NULL,
      tempo_minutos INTEGER NOT NULL,
      codigo TEXT UNIQUE,
      status TEXT DEFAULT 'rascunho',
      questoes JSONB NOT NULL,
      inicia_em TIMESTAMP,
      encerra_em TIMESTAMP,
      criado_em TIMESTAMP DEFAULT NOW()
    )
  `);

  await db.query(`
    ALTER TABLE provas_professor
    ADD COLUMN IF NOT EXISTS max_alunos INTEGER DEFAULT 1
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS provas_professor_participantes(
      id SERIAL PRIMARY KEY,
      prova_id INTEGER REFERENCES provas_professor(id) ON DELETE CASCADE,
      aluno_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      entrou_em TIMESTAMP DEFAULT NOW(),
      UNIQUE(prova_id, aluno_id)
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS respostas_provas_professor(
      id SERIAL PRIMARY KEY,
      prova_id INTEGER REFERENCES provas_professor(id) ON DELETE CASCADE,
      aluno_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
      respostas JSONB NOT NULL,
      acertos INTEGER NOT NULL,
      total INTEGER NOT NULL,
      percentual REAL NOT NULL,
      finalizada_em TIMESTAMP DEFAULT NOW(),
      UNIQUE(prova_id, aluno_id)
    )
  `);

  await db.query(`
    ALTER TABLE respostas_provas_professor
    ADD COLUMN IF NOT EXISTS finalizada BOOLEAN DEFAULT FALSE
  `);

  console.log('Banco OK');
  return true;
}

async function criarAdmMaster() {
  try {
    const email = 'adm@formulavest.com';
    const senha = process.env.MASTER_PASSWORD;

    if (!senha) {
      console.warn('MASTER_PASSWORD nao definido; ADM master nao foi criado.');
      return;
    }

    const existe = await db.query(
      `
      SELECT id
      FROM usuarios
      WHERE email = $1
    `,
      [email]
    );

    if (existe.rows.length > 0) {
      console.log('ADM master ja existe');
      return;
    }

    const empresa = await db.query(`
      INSERT INTO empresas(nome)
      VALUES('FormulaVest')
      RETURNING id
    `);

    const empresaId = empresa.rows[0].id;
    const hash = await bcrypt.hash(senha, 10);

    await db.query(
      `
      INSERT INTO usuarios(
        username,
        email,
        senha,
        role,
        empresa_id,
        verificado
      )
      VALUES(
        $1,$2,$3,$4,$5,TRUE
      )
    `,
      [
        'ADM',
        email,
        hash,
        'formulavest_master',
        empresaId
      ]
    );

    console.log('ADM MASTER CRIADO');
  } catch (err) {
    console.error('Erro ao criar ADM:', err);
  }
}

module.exports = {
  criarAdmMaster,
  db,
  initDB
};
