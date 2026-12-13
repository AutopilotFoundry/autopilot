// Прокрутка к элементу внутри ближайшего прокручиваемого контейнера. scrollIntoView двигает и предков
// с overflow hidden (оболочку окна, сам документ), из-за чего уезжают заголовок и боковая панель
export function scrollToElement(
  element: HTMLElement,
  behavior: ScrollBehavior = "auto",
): void {
  const container = scrollParent(element);
  if (!container) return;
  const margin =
    Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
  const top =
    element.getBoundingClientRect().top -
    container.getBoundingClientRect().top +
    container.scrollTop -
    margin;
  container.scrollTo({ top, behavior });
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}
