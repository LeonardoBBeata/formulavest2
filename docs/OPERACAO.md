# Operação e manutenção

## Checagens antes de publicar

Na raiz do projeto, execute:

```powershell
npm run lint
npm run check:ui
npm audit
npm test
```

`check:ui` procura IDs HTML duplicados e links ou recursos locais que apontam para arquivos ausentes. Ele não substitui uma revisão visual em telas grandes e pequenas.

## Backup do PostgreSQL

O comando `npm run db:backup` usa `pg_dump` no formato custom e grava um arquivo `.dump` em `backups/`. O padrão retém 14 dias. Para definir outro destino ou retenção, configure `BACKUP_DIR` e `BACKUP_RETENTION_DAYS` antes de executar. `DATABASE_URL` precisa apontar para o banco correto e o cliente `pg_dump` deve estar instalado.

Exemplo no PowerShell:

```powershell
$env:DATABASE_URL = "postgresql://usuario:senha@host:5432/formulavest"
$env:BACKUP_DIR = "D:\FormulaVestBackups"
$env:BACKUP_RETENTION_DAYS = "30"
npm run db:backup
```

Guarde ao menos uma cópia fora do computador e do servidor da aplicação. O diretório local `backups/` é ignorado pelo Git e não deve ser considerado armazenamento durável em um host com disco efêmero.

## Conferir e restaurar um backup

Primeiro liste o conteúdo do arquivo sem alterar o banco:

```powershell
pg_restore --list "D:\FormulaVestBackups\formulavest-AAAA-MM-DDTHH-MM-SS-sssZ.dump"
```

Prefira restaurar em um banco PostgreSQL vazio e separado, para validar o arquivo sem afetar dados ativos:

```powershell
$env:RESTORE_DATABASE_URL = "postgresql://usuario:senha@host:5432/formulavest_restore"
pg_restore --no-owner --dbname $env:RESTORE_DATABASE_URL "D:\FormulaVestBackups\formulavest-AAAA-MM-DDTHH-MM-SS-sssZ.dump"
```

Depois da restauração, confira as tabelas e execute `npm run db:migrate` apontando `DATABASE_URL` para o banco restaurado. Só substitua um banco ativo após obter outro backup e confirmar o destino; opções de limpeza do `pg_restore` podem apagar objetos existentes.

## Variáveis e ambientes

- Mantenha `.env` local fora do Git; use `.env.example` como catálogo de variáveis.
- Configure segredos diferentes para desenvolvimento e produção. Nunca coloque tokens ou senhas no HTML, JavaScript público, logs ou commits.
- A configuração de email e códigos temporários está descrita em [Revisão de segurança do deploy](REVISAO_SEGURANCA_DEPLOY.md). Não trate códigos exibidos pela interface como autenticação multifator.
- O backup automático diário do Windows pode ser registrado com `npm run db:backup:schedule`; isso cria uma tarefa no Agendador do Windows e não agenda backups no host de produção.
