// On Windows the scripts of Reynr's plugins also run inside the page shown in the preview, where they
// replace alert(), confirm() and Notification with versions that cannot work there, and catch clicks
// on links. This keeps the page's own; frame-guard-end.js puts them back once the plugins are done.
if (window !== window.top) {
  const own = ["alert", "confirm", "Notification"].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(window, name),
  ]);
  window[Symbol.for("reynr.frame")] = own;
  window.addEventListener = () => {};
}
