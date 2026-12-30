export const createPendingDashboardSaves = () => {
  const pending = new Set<Promise<unknown>>()

  const track = <Result>(save: Result | PromiseLike<Result>) => {
    const tracked = Promise.resolve(save).finally(() => {
      pending.delete(tracked)
    })
    pending.add(tracked)
    return tracked
  }

  const hasPending = () => pending.size > 0

  const drain = async () => {
    while (pending.size > 0) {
      const results = await Promise.allSettled(pending)
      const failed = results.find(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected',
      )
      if (failed !== undefined) throw failed.reason
    }
  }

  return { drain, hasPending, track }
}
