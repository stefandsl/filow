// Route bundles in one server share only cancellation state and a digest of the prompt.
export type PictureRead = { controller: AbortController; key?: string; finished?: boolean; until: number };
export const pictureState = globalThis as typeof globalThis & { filowPictureRead?: PictureRead };

export function cancelPictureRead() {
  pictureState.filowPictureRead?.controller.abort();
  delete pictureState.filowPictureRead;
}
