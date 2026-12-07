export const PASSWORD_RECOVERY_STORAGE_KEY = 'modu-work.password-recovery.v1';
export const PASSWORD_RESET_REDIRECT = 'teum://reset-password';

export function parseRecoveryCode(input: string): string {
  const url = new URL(input);
  if (url.protocol !== 'teum:' || url.hostname !== 'reset-password' || (url.pathname !== '' && url.pathname !== '/')
    || url.username || url.password || url.port || url.hash || url.searchParams.has('error') || url.searchParams.has('error_code')) throw new Error('invalid_recovery_link');
  const codes = url.searchParams.getAll('code');
  if (codes.length !== 1 || !/^[A-Za-z0-9_-]{16,512}$/.test(codes[0])) throw new Error('invalid_recovery_link');
  if ([...url.searchParams.keys()].some(key => key !== 'code')) throw new Error('invalid_recovery_link');
  return codes[0];
}

export function validateNewPassword(password: string, confirmation: string) {
  if (password.length < 8) throw new Error('비밀번호는 8자 이상 입력해 주세요.');
  if (password !== confirmation) throw new Error('비밀번호 확인이 일치하지 않습니다.');
}

type RecoverySession = { userId: string; email: string; expiresAt: number };
type RecoveryTransport = {
  send(email: string, redirectTo: string): Promise<void>;
  exchange(code: string): Promise<RecoverySession & { recovery: boolean }>;
  verifyOwner(): Promise<string | null>;
  update(password: string): Promise<void>;
  clear(options?: { keepPendingRequest?: boolean }): Promise<void>;
};

export function createPasswordRecovery(transport: RecoveryTransport, now = () => Date.now()) {
  let session: RecoverySession | undefined;
  let exchanging: { code: string; promise: Promise<RecoverySession> } | undefined;
  let sending = false;
  let updating = false;
  let generation = 0;
  let cancelling = false;
  return {
    async request(email: string) {
      if (sending || updating || cancelling) throw new Error('잠시 후 다시 시도해 주세요.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('이메일 주소를 확인해 주세요.');
      sending = true;
      try {
        generation++;
        session = undefined;
        const previous = exchanging?.promise;
        exchanging = undefined;
        await previous?.catch(() => {});
        await transport.clear({ keepPendingRequest: true });
        await transport.send(email.trim(), PASSWORD_RESET_REDIRECT);
      }
      finally { sending = false; }
    },
    accept(url: string, routeCode?: string): Promise<RecoverySession> {
      if (sending || updating || cancelling) throw new Error('recovery_busy');
      const code = parseRecoveryCode(url);
      if (routeCode !== undefined && routeCode !== code) throw new Error('invalid_recovery_link');
      if (exchanging?.code === code) return exchanging.promise;
      const previous = exchanging?.promise;
      session = undefined;
      const ticket = ++generation;
      const promise = (async () => {
        if (previous) {
          await previous.catch(() => {});
          if (ticket !== generation) throw new Error('invalid_recovery_link');
        }
        const result = await transport.exchange(code);
        if (!result.recovery || !result.userId || !result.email || result.expiresAt * 1000 <= now()) {
          await transport.clear(); throw new Error('invalid_recovery_link');
        }
        if (ticket !== generation) throw new Error('invalid_recovery_link');
        session = result;
        return result;
      })().catch(() => {
        // An older email can fail verification while the latest email is still valid.
        if (ticket === generation) { session = undefined; exchanging = undefined; }
        throw new Error('invalid_recovery_link');
      });
      exchanging = { code, promise };
      return promise;
    },
    async update(password: string, confirmation: string) {
      if (updating || cancelling) throw new Error('처리 중입니다.');
      validateNewPassword(password, confirmation);
      updating = true;
      try {
        if (!session || session.expiresAt * 1000 <= now() || await transport.verifyOwner() !== session.userId) throw new Error('invalid_recovery_link');
        await transport.update(password);
        session = undefined; exchanging = undefined; generation++;
        try { await transport.clear(); return { cleanupPending: false }; }
        catch { return { cleanupPending: true }; }
      } finally { updating = false; }
    },
    async cancel() {
      if (sending || updating || cancelling) throw new Error('recovery_busy');
      cancelling = true; generation++; session = undefined;
      const previous = exchanging?.promise; exchanging = undefined;
      try { await previous?.catch(() => {}); await transport.clear(); }
      finally { cancelling = false; }
    },
  };
}
