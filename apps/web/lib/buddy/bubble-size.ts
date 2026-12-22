/** Measure content, never the animated container, so updates cannot feed back into the observer. */
export function observeBubbleSize(inner: HTMLElement, outer: HTMLElement, Observer = ResizeObserver) {
  const size = () => {
    outer.style.width = `${inner.offsetWidth + 28}px`;
    outer.style.height = `${inner.offsetHeight + 20}px`;
  };
  size();
  const observer = new Observer(size);
  // The border box: the move grip adds only padding to the content (okfilow.css), which a content-box
  // observer never reports, so the bubble stayed short and the grip lay over the first line.
  observer.observe(inner, { box: "border-box" });
  return () => observer.disconnect();
}
