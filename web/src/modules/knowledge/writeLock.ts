export class KnowledgeWriteLock {
  private active?: AbortController;

  async run<T>(perform: (signal: AbortSignal) => Promise<T>, setBusy: (busy: boolean) => void): Promise<T> {
    if (this.active) throw new Error('正在处理图谱写入，请等待结果');
    const request = new AbortController();
    this.active = request;
    try {
      setBusy(true);
      return await perform(request.signal);
    } finally {
      this.active = undefined;
      setBusy(false);
    }
  }

  abort() {
    this.active?.abort();
  }
}
