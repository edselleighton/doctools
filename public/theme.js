// Runs before the page is drawn, so a saved theme never flashes the other one first.
try {
  const theme = localStorage.getItem('doctools-theme')
  if (theme) document.documentElement.dataset.theme = theme
} catch {
  // Storage is blocked: follow the device.
}
