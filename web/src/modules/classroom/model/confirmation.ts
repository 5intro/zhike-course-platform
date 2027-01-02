export interface ImportResult {
  id: string;
  total: number;
  createdAccounts: number;
  skipped: number;
  replayed: boolean;
  initialCredentials: { studentNo: string; displayName: string; initialPassword: string }[];
}

// Each preview owns one key. Never retain the resolved promise or password list here.
export function createConfirmation(id: string, key: string) {
  let state: 'ready' | 'sending' | 'done' = 'ready';
  return async (send: (id: string, key: string) => Promise<ImportResult>) => {
    if (state !== 'ready') return;
    state = 'sending';
    try {
      const result = await send(id, key);
      if (result.id !== id) throw new Error('导入批次不一致，请核对名单后重试');
      state = 'done';
      return result.replayed ? { ...result, initialCredentials: [] } : result;
    } catch (error) {
      state = 'ready';
      throw error;
    }
  };
}

export function confirmationNotice(result: ImportResult) {
  if (!result.skipped) return '学生名单已确认';
  return '已自动排除重复学生 ' + result.skipped + ' 人，导入 ' + (result.total - result.skipped) + ' 人';
}
