module.exports = function registerAuthRoutes(app, deps = {}) {
  const { authLimiter, bcrypt, crypto, db, enviarEmail, gerarToken, loginLimiter, validator } = deps;
  const exposeTestCodes = process.env.NODE_ENV === 'production'
    ? process.env.TEMPORARY_OTP_DISPLAY === 'true'
    : process.env.EXPOSE_TEST_CODES === 'true';

  // Persist only a hash, so a database disclosure does not reveal live sessions.
  const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
  const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

  // Helper: create a refresh token record
  async function createRefreshToken(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)); // 30 days
    await db.query(`INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1,$2,$3)`, [userId, hashToken(token), expiresAt]);
    return { token, expiresAt };
  }

  async function rotateRefreshToken(oldToken) {
    // find existing
    const r = await db.query(`DELETE FROM refresh_tokens WHERE token=$1 RETURNING user_id`, [hashToken(oldToken)]);
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    return createRefreshToken(row.user_id);
  }

  async function revokeRefreshToken(token) {
    if (!token) return;
    await db.query(`DELETE FROM refresh_tokens WHERE token=$1`, [hashToken(token)]);
  }

  function accessCookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000
    };
  }

  async function enviarCodigo(user, assunto, texto) {
    const codigo = crypto.randomInt(100000, 1000000).toString();
    await db.query(`
      UPDATE usuarios
      SET codigo_verificacao = $1,
          codigo_verificacao_expira = NOW() + INTERVAL '10 minutes'
      WHERE id = $2
    `, [hashCode(codigo), user.id]);

    const entrega = await enviarEmail(user.email, assunto, texto(codigo));
    if (!entrega?.ok) {
      await db.query(`
        UPDATE usuarios
        SET codigo_verificacao = NULL, codigo_verificacao_expira = NULL
        WHERE id = $1
      `, [user.id]);
      return { ok: false, reason: entrega?.reason || 'provider' };
    }
    return {
      ok: true,
      simulated: Boolean(entrega.simulated),
      devCodigo: exposeTestCodes ? codigo : undefined
    };
  }

app.post('/register', async (req, res) => {
    try {
        const username = req.body.username?.trim();
        const email = req.body.email?.toLowerCase().trim();
        const senha = req.body.senha;
   

        // validações
        if (!username || username.length < 3) {
            return res.status(400).json({
                error: 'Usuário inválido (mínimo 3 caracteres)'
            });
        }

        if (!validator.isEmail(email || '')) {
            return res.status(400).json({
                error: 'Email inválido'
            });
        }

        if (!senha || senha.length < 8) {
            return res.status(400).json({
                error: 'Senha deve ter mínimo 8 caracteres'
            });
        }

        // verificar se já existe
        const existe = await db.query(
            `
            SELECT id
            FROM usuarios
            WHERE username = $1
               OR email = $2
            `,
            [username, email]
        );

        if (existe.rows.length > 0) {
            return res.status(400).json({
                error: 'Usuário ou email já existe'
            });
        }

        // gerar hash da senha
        const hash = await bcrypt.hash(senha, 10);

        const criado = await db.query(
            `
INSERT INTO usuarios (
  username,
  email,
  senha,
  role,
  codigo_verificacao,
  codigo_verificacao_expira,
  verificado
)
VALUES ($1,$2,$3,$4,$5,NOW() + INTERVAL '10 minutes',FALSE)
RETURNING id, email
            `,
            [
                username,
                email,
                hash,
                'aluno',
                null
            ]
        );

        const emailResult = await enviarCodigo(
            criado.rows[0],
            'Código de verificação - FórmulaVest',
            codigo => `Seu código de verificação é: ${codigo}`
        );

        if (!emailResult.ok) {
            await db.query('DELETE FROM usuarios WHERE id = $1 AND verificado = FALSE', [criado.rows[0].id]);
            return res.status(503).json({ error: 'Não foi possível enviar o código. Verifique o serviço de e-mail e tente novamente.' });
        }

        return res.json({
            ok: true,
            message: emailResult.simulated ? 'Código temporário gerado.' : 'Código enviado para seu e-mail.',
            email_enviado: !emailResult.simulated,
            envio_simulado: emailResult.simulated,
            dev_codigo: emailResult.devCodigo
        });

    } catch (err) {
        console.error('ERRO NO REGISTER:', err);

        return res.status(500).json({
            error: 'Erro interno no registro'
        });
    }
});

app.post('/reenviar-verificacao', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    const userResult = await db.query('SELECT id, email, verificado FROM usuarios WHERE email = $1', [email]);
    const user = userResult.rows[0];
    if (!user || user.verificado) return res.json({ ok: true, message: 'Se necessário, um novo código será enviado.' });

    const delivery = await enviarCodigo(user, 'Código de verificação - FórmulaVest', codigo => `Seu código de verificação é: ${codigo}`);
    if (!delivery.ok) return res.status(503).json({ error: 'Não foi possível enviar o código agora. Tente novamente mais tarde.' });
    return res.json({
      ok: true,
      message: delivery.simulated ? 'Código temporário gerado.' : 'Novo código enviado.',
      email_enviado: !delivery.simulated,
      envio_simulado: delivery.simulated,
      dev_codigo: delivery.devCodigo
    });
  } catch (err) {
    console.error('Erro ao reenviar verificação:', err);
    return res.status(500).json({ error: 'Erro ao reenviar código' });
  }
});

// ======================
// MIDDLEWARE ADM
// ======================


// ======================
// VERIFY EMAIL
// ======================

app.post('/verificar-email', async (req, res) => {

    try {

        const email =
            req.body.email?.toLowerCase().trim();

        const {
            codigo
        } = req.body;

        const result =
            await db.query(
                `
                SELECT *
                FROM usuarios
                WHERE email=$1
                `,
                [email]
            );

        const user =
            result.rows[0];

        if (!user) {
            return res.status(404).json({
                error:
                    'Usuário não encontrado'
            });
        }

        if (!codigo || user.codigo_verificacao !== hashCode(codigo) || !user.codigo_verificacao_expira || new Date(user.codigo_verificacao_expira) <= new Date()) {
            return res.status(400).json({
                error:
                    'Código inválido'
            });
        }

        await db.query(
            `
            UPDATE usuarios
            SET
                verificado=TRUE,
                codigo_verificacao=NULL,
                codigo_verificacao_expira=NULL
            WHERE id=$1
            `,
            [user.id]
        );

        res.json({
            ok: true
        });

    } catch (err) {
        console.log(err);

        res.status(500).json({
            error:
                'Erro verificação'
        });
    }
});


app.post(
  "/login-iniciar",
  loginLimiter,
  async (req, res) => {
    try {
      const { email, senha } = req.body;

      const emailNormalizado =
        email?.toLowerCase()?.trim();

      if (!emailNormalizado) {
        return res.status(400).json({
          error: "Email obrigatório"
        });
      }

      if (!senha) {
        return res.status(400).json({
          error: "Senha obrigatória"
        });
      }

      const result = await db.query(`
        SELECT *
        FROM usuarios
        WHERE email = $1
      `, [emailNormalizado]);

      const user = result.rows[0];
      const senhaOk = user ? await bcrypt.compare(senha, user.senha) : false;

      if (!user || !senhaOk) {
        return res.status(401).json({
          error: "Credenciais inválidas"
        });
      }

      if (!user.verificado) {
        return res.status(403).json({
          error: "Verifique seu email primeiro"
        });
      }

      if (user.banido) {
        return res.status(403).json({
          error: "Usuário banido"
        });
      }

      const delivery = await enviarCodigo(user, 'Código de login - FórmulaVest', codigo => `Seu código é: ${codigo}`);
      if (!delivery.ok) {
        return res.status(503).json({ error: 'Não foi possível enviar o código de login. Tente novamente mais tarde.' });
      }

      res.json({
        ok: true,
        email_enviado: !delivery.simulated,
        envio_simulado: delivery.simulated,
        dev_codigo: delivery.devCodigo
      });

    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Erro login"
      });
    }
  }
);
app.post(
  "/login-confirmar",
  loginLimiter,
  async (req, res) => {
    try {
      const {
        email,
        senha,
        codigo
      } = req.body;

      const emailNormalizado =
        email?.toLowerCase()?.trim();

      if (!emailNormalizado) {
        return res.status(400).json({
          error: "Email obrigatório"
        });
      }

      const result = await db.query(`
        SELECT *
        FROM usuarios
        WHERE email = $1
      `, [emailNormalizado]);

      const user = result.rows[0];
      const senhaOk = user ? await bcrypt.compare(senha, user.senha) : false;

      if (!user || !senhaOk) {
        return res.status(401).json({
          error: "Credenciais inválidas"
        });
      }

      if (user.banido) {
        return res.status(403).json({
          error: "Usuário banido"
        });
      }

      if (!user.verificado) {
        return res.status(403).json({ error: 'Verifique seu email primeiro' });
      }

      if (!codigo) {
        return res.status(400).json({ error: "Código inválido" });
      }

      const consumedCode = await db.query(`
        UPDATE usuarios
        SET codigo_verificacao = NULL, codigo_verificacao_expira = NULL
        WHERE id = $1
          AND codigo_verificacao = $2
          AND codigo_verificacao_expira > NOW()
        RETURNING id, username, role, empresa_id, escola_id, sala_id, token_version
      `, [user.id, hashCode(codigo)]);
      const authenticatedUser = consumedCode.rows[0];
      if (!authenticatedUser) return res.status(400).json({ error: 'Código inválido' });

      const token = gerarToken(authenticatedUser);
      res.cookie('accessToken', token, accessCookieOptions());

      // create refresh token and set httpOnly cookie
      try {
        const { token: refreshToken } = await createRefreshToken(authenticatedUser.id);
        const cookieOptions = {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 30 * 24 * 60 * 60 * 1000
        };
        res.cookie('refreshToken', refreshToken, cookieOptions);
      } catch (err) {
        console.error('Erro ao criar refresh token', err);
      }

      res.json({
        ok: true,
        role: authenticatedUser.role,
        empresa_id: authenticatedUser.empresa_id,
        escola_id: authenticatedUser.escola_id,
        sala_id: authenticatedUser.sala_id
      });

    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Erro login"
      });
    }
  }
);

app.post(
  "/forgot-password",
  async (req, res) => {
    try {
      const email = String(req.body.email || '').toLowerCase().trim();

      const result =
        await db.query(`
          SELECT id
          FROM usuarios
          WHERE email=$1
        `, [email]);

      if (
        result.rows.length === 0
      ) {
        return res.json({
          message:
            "Se o email existir, enviaremos um link."
        });
      }

      const token = crypto.randomBytes(32).toString('base64url');

      await db.query(`
        UPDATE usuarios
        SET
          reset_token=$1,
          reset_expira=
            NOW() + INTERVAL '1 hour'
        WHERE email=$2
      `, [hashToken(token), email]);

      const resetHost = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || (
        process.env.NODE_ENV === 'production'
          ? 'https://formulavest.onrender.com'
          : `${req.protocol}://${req.get('host')}`
      );
      const link = `${resetHost.replace(/\/$/, '')}/reset-password.html?token=${token}`;

      const delivery = await enviarEmail(
        email,
        "Recuperar senha - FórmulaVest",
        `Acesse: ${link}`,
        `
        <h2>Recuperar senha</h2>
        <p>Clique abaixo:</p>
        <a href="${link}">
          Alterar senha
        </a>
        `
      );

      if (!delivery?.ok || (delivery.simulated && process.env.NODE_ENV === 'production')) {
        await db.query(`
          UPDATE usuarios
          SET reset_token = NULL, reset_expira = NULL
          WHERE email = $1
        `, [email]);
        console.warn('Email de recuperação não enviado:', delivery?.reason || 'provider');
        return res.status(503).json({
          error: 'Não foi possível enviar o email de recuperação. Tente novamente mais tarde.'
        });
      }

      if (delivery.simulated) {
        return res.json({
          message: 'O email está simulado no ambiente local. Use o link abaixo para redefinir a senha.',
          dev_link: link
        });
      }

      res.json({
        message:
          "Se o email existir, enviaremos um link."
      });

    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Erro"
      });
    }
  }
);

app.post(
  "/reset-password",
  async (req, res) => {
    try {
      const {
        token,
        senha
      } = req.body;

      if (typeof token !== 'string' || token.length < 32 || token.length > 256) {
        return res.status(400).json({ error: 'Token inválido ou expirado' });
      }

      if (
        !senha ||
        senha.length < 8
      ) {
        return res
          .status(400)
          .json({
            error:
              "Senha muito curta"
          });
      }

      const result =
        await db.query(`
          SELECT *
          FROM usuarios
          WHERE reset_token=$1
          AND reset_expira > NOW()
        `, [hashToken(token)]);

      const user =
        result.rows[0];

      if (!user) {
        return res
          .status(400)
          .json({
            error:
              "Token inválido ou expirado"
          });
      }

      const hash =
        await bcrypt.hash(
          senha,
          10
        );

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const consumed = await client.query(`
        UPDATE usuarios
        SET
          senha=$1,
          reset_token=NULL,
          reset_expira=NULL,
          token_version = COALESCE(token_version, 0) + 1
        WHERE id=$2 AND reset_token=$3 AND reset_expira > NOW()
        RETURNING id
      `, [hash, user.id, hashToken(token)]);
        if (!consumed.rows.length) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Token inválido ou expirado' });
        }
        await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [user.id]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }

      res.json({
        ok: true,
        message:
          "Senha alterada"
      });

    } catch (err) {
      console.error(err);

      res.status(500).json({
        error:
          "Erro ao resetar senha"
      });
    }
  }
);

// ======================
// TOKEN REFRESH
// ======================
app.post('/token/refresh', async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;
    if (!token) return res.status(401).json({ error: 'Refresh token ausente' });

    const result = await db.query(`SELECT * FROM refresh_tokens WHERE token=$1`, [hashToken(token)]);
    const row = result.rows[0];
    if (!row) return res.status(401).json({ error: 'Refresh token inválido' });

    if (new Date(row.expires_at) < new Date()) {
      await db.query(`DELETE FROM refresh_tokens WHERE id=$1`, [row.id]);
      return res.status(401).json({ error: 'Refresh token expirado' });
    }

    // load user
    const userRes = await db.query(`SELECT * FROM usuarios WHERE id=$1 AND banido = FALSE AND verificado = TRUE`, [row.user_id]);
    const user = userRes.rows[0];
    if (!user) return res.status(401).json({ error: 'Usuário inválido' });

    // rotate refresh token
    const rotated = await rotateRefreshToken(token);
    if (!rotated) {
      res.clearCookie('refreshToken', { path: '/' });
      res.clearCookie('accessToken', { path: '/' });
      return res.status(401).json({ error: 'Refresh token já utilizado ou inválido' });
    }
    const { token: newRefresh } = rotated;
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000
    };
    res.cookie('refreshToken', newRefresh, cookieOptions);

    res.cookie('accessToken', gerarToken(user), accessCookieOptions());
    res.json({ ok: true, role: user.role, empresa_id: user.empresa_id, escola_id: user.escola_id, sala_id: user.sala_id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro refresh token' });
  }
});

app.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;
    if (token) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const revoked = await client.query(
          'DELETE FROM refresh_tokens WHERE token = $1 RETURNING user_id',
          [hashToken(token)]
        );
        if (revoked.rows[0]) {
          await client.query(
            'UPDATE usuarios SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1',
            [revoked.rows[0].user_id]
          );
          await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [revoked.rows[0].user_id]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }
    const cookieOptions = { path: '/', secure: process.env.NODE_ENV === 'production', sameSite: 'lax' };
    res.clearCookie('refreshToken', cookieOptions);
    res.clearCookie('accessToken', cookieOptions);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao deslogar' });
  }
});
};
