-- Users can connect more AI services, and any other one with an OpenAI-compatible API ("custom") at
-- an address they name. The API checks that address whenever it connects.

alter table public.provider_credentials
  drop constraint provider_credentials_provider_check,
  add constraint provider_credentials_provider_check check (
    provider in (
      'openrouter', 'anthropic', 'openai', 'google', 'groq', 'nvidia', 'mistral', 'deepseek', 'xai',
      'custom'
    )
  ),
  add column base_url text,
  add constraint provider_credentials_base_url_check check (
    case
      when provider = 'custom'
        then base_url is not null and base_url like 'https://%' and length(base_url) <= 300
      else base_url is null
    end
  );
