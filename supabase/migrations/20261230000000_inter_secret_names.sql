-- Permite guardar no painel as credenciais do Banco Inter (teste e produção).
alter table public.integration_secrets drop constraint if exists integration_secrets_name_check;
alter table public.integration_secrets add constraint integration_secrets_name_check check (
  name in (
    'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'AI_COMPATIBLE_API_KEY',
    'MP_ACCESS_TOKEN_TEST', 'MP_ACCESS_TOKEN_PROD', 'MP_WEBHOOK_SECRET',
    'INTER_CLIENT_ID_TEST', 'INTER_CLIENT_SECRET_TEST', 'INTER_CLIENT_ID_PROD', 'INTER_CLIENT_SECRET_PROD'
  )
);
