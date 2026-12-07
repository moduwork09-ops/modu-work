// @ts-ignore Deno resolves explicit .ts imports; the mobile project uses Metro resolution.
import { handlePlaceSearch } from './handler.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

function serverKey(): string {
  const named = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  return named.backend_admin || named.default || Deno.env.get('BACKEND_ADMIN_KEY')
    || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

Deno.serve((request: Request) => handlePlaceSearch(request, () => ({
  url: Deno.env.get('SUPABASE_URL') || '',
  backendKey: serverKey(),
  kakaoKey: Deno.env.get('KAKAO_REST_API_KEY') || '',
})));
