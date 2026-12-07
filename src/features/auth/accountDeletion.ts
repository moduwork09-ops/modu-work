export type AccountDeletionResult = { status: 'deleted'; cleanupPending: boolean };
type Dependencies = {
  currentOwner(): Promise<string | null>;
  request(owner: string): Promise<unknown>;
  cleanup(owner: string): Promise<void>;
};

export function accountDeletionErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' ? `${String((error as { code?: unknown }).code ?? '')} ${String((error as { message?: unknown }).message ?? '')}` : '';
  if (code.includes('deletion_shared_event_contract_conflict')) return '다른 구성원이 사용하는 공동 일정의 작성자 정보를 안전하게 정리할 수 있는지 서버 확인이 필요해요. 탈퇴 처리를 중단했으며 변경은 취소됩니다. moduwork09@gmail.com으로 문의해 주세요.';
  if (code.includes('deletion_preset_reference_conflict')) return '프리셋 공유 코드나 사용·검증 이력이 다른 사용자와 연결되어 있어 안전한 정리가 필요해요. 탈퇴 처리를 중단했으며 변경은 취소됩니다. moduwork09@gmail.com으로 문의해 주세요.';
  if (code.includes('deletion_single_group_foreign_data_conflict')) return '혼자 남은 그룹에 다른 사람이 작성한 일정이나 정보가 남아 있어 자동 삭제를 중단했어요. 다른 사람의 자료는 삭제하지 않습니다. moduwork09@gmail.com으로 문의해 주세요.';
  if (code.includes('deletion_group_successor_conflict')) return '소유권을 넘길 수 있는 활성 멤버 또는 그룹 권한 정보를 확인하지 못했어요. 탈퇴 처리를 중단했으며 변경은 취소됩니다. 그룹 상태를 확인하거나 문의해 주세요.';
  if (code.includes('deletion_foreign_data_conflict') || code.includes('shared_data_review_required')) return '공유 자료의 안전한 처리에 서버 확인이 필요해 탈퇴를 중단했어요. 다른 사용자의 자료는 삭제하지 않습니다. moduwork09@gmail.com으로 문의해 주세요.';
  if (code.includes('deletion_contract_unverified') || code.includes('PGRST202')) return '서버의 안전한 탈퇴 처리 준비 또는 삭제 계약을 확인하지 못했어요. 완료로 처리하지 않았습니다. moduwork09@gmail.com으로 문의해 주세요.';
  if (code.includes('account_changed')) return '로그인 계정이 변경되었어요. 현재 계정을 확인한 뒤 다시 시도해 주세요.';
  return '탈퇴 완료를 확인하지 못했어요. 완료로 처리하지 않았습니다. 네트워크를 확인해 다시 시도하거나 moduwork09@gmail.com으로 문의해 주세요.';
}

// The expected owner is an equality guard, never an arbitrary deletion target.
export function createAccountDeletionController(deps: Dependencies) {
  let pending: Promise<AccountDeletionResult> | undefined;
  let pendingOwner: string | undefined;
  return {
    run(owner: string): Promise<AccountDeletionResult> {
      if (pending) return owner === pendingOwner ? pending : Promise.reject(new Error('account_changed'));
      pendingOwner = owner;
      pending = (async (): Promise<AccountDeletionResult> => {
        if (!owner || await deps.currentOwner() !== owner) throw new Error('account_changed');
        const result = await deps.request(owner);
        if (!result || typeof result !== 'object' || !['deleted', 'already_deleted'].includes(String((result as { status?: unknown }).status))
          || (result as { user_id?: unknown }).user_id !== owner) throw new Error('Deletion confirmation missing');
        try { await deps.cleanup(owner); return { status: 'deleted', cleanupPending: false }; }
        catch { return { status: 'deleted', cleanupPending: true }; }
      })().finally(() => { pending = undefined; pendingOwner = undefined; });
      return pending;
    },
  };
}
