// Route bundles in one server share only cancellation state and a digest of the prompt.
export type PictureRead = { controller: AbortController; key?: string; finished?: boolean; until: number };
/** The read of the conversation between two questions. `followed`: a message list that starts with it is queued. */
export type HistoryRead = { controller: AbortController; key?: string; followed?: boolean };
export const pictureState = globalThis as typeof globalThis & { filowPictureRead?: PictureRead; filowHistoryRead?: HistoryRead };

export function dropPictureRead() {
  pictureState.filowPictureRead?.controller.abort();
  delete pictureState.filowPictureRead;
}

/** The next message list on the model: it queues behind a history read it starts with, and aborts any other. */
export function followHistoryRead(key?: string) {
  const read = pictureState.filowHistoryRead;
  if (!read) return;
  if (key && read.key === key) read.followed = true;
  else {
    read.controller.abort();
    delete pictureState.filowHistoryRead;
  }
}

/** Something else is asked: no early read of either kind goes on. */
export function cancelPictureRead() {
  dropPictureRead();
  followHistoryRead();
}
