# Supabase (PostgreSQL)

O FormulaVest continua usando o driver pg e as migrations SQL do repositório. O Supabase fornece o PostgreSQL gerenciado; a autenticação da aplicação continua sendo a atual.

## Preparar o projeto

1. Crie um projeto no [Supabase](https://supabase.com/dashboard) e escolha uma região próxima do serviço que hospeda o FormulaVest.
2. Em Project Settings → Database → Connection string, copie a URL de conexão do pooler para DATABASE_URL. Para o backend Node persistente, prefira o modo Session. Se o host da aplicação só tiver IPv4, use o pooler compatível com IPv4.
3. Copie também a URL Direct connection para MIGRATION_DATABASE_URL. O runner de migrations usa um advisory lock de sessão, por isso precisa da conexão direta.
4. Troque [YOUR-PASSWORD] pela senha do banco. Se a senha tiver caracteres especiais, use a versão URL-encoded.
5. Configure DATABASE_SSL=true e DB_POOL_MAX=5.
6. Guarde as duas URLs como variáveis secretas no host da aplicação. Não as coloque no frontend, em commits ou em logs.

Em desenvolvimento local, você pode deixar DATABASE_URL apontando para o Postgres local. Para aplicar as migrations no Supabase manualmente, defina temporariamente as duas URLs no ambiente e execute:

```powershell
$env:DATABASE_URL = "<url do pooler>"
$env:MIGRATION_DATABASE_URL = "<url direta>"
$env:DATABASE_SSL = "true"
npm run db:migrate
```

O comando é idempotente: registra cada arquivo em schema_migrations e pula migrations que já foram aplicadas. O deploy do Render agora solicita as duas URLs como variáveis manuais, em vez de criar um banco próprio.

## Proteção da API Supabase

A migration 015_supabase_rls.sql ativa Row Level Security em todas as tabelas public. O backend continua acessando o banco com sua conexão de servidor; as chaves públicas da Data API não recebem políticas e, portanto, não conseguem ler ou alterar as tabelas. A aplicação não usa o Supabase Auth nem o anon key para suas consultas.

Toda tabela public criada em uma migration futura também precisa ativar RLS. Se mais tarde o frontend for conectar direto ao Supabase, será necessário desenhar políticas para esse fluxo de autenticação antes de conceder acesso.

## Arquivos enviados

Fotos de perfil ainda são gravadas em public/uploads pelo middleware atual. Um banco Supabase não torna esse diretório persistente; antes de usar instâncias com disco efêmero ou múltiplas instâncias, mova essas fotos para Supabase Storage ou outro armazenamento persistente e migre as URLs existentes.

## Verificação

- Confirme que o host registrado no log de inicialização é o host do Supabase, sem expor a URL completa.
- Rode npm run db:migrate e confira que 015_supabase_rls.sql aparece como aplicada.
- Entre como aluno, professor e administrador e valide as rotas que leem e gravam dados.
- No Supabase, confirme que as tabelas do schema public mostram RLS ativado.
