for (const button of document.querySelectorAll('.copy')) {
  const icon = button.firstElementChild
  const command = button.previousElementSibling
  let timer
  button.addEventListener('click', async () => {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(command.textContent)
      button.textContent = 'Copied'
    } catch {
      window.getSelection().selectAllChildren(command)
      button.textContent = 'Selected'
    }
    timer = setTimeout(() => button.replaceChildren(icon), 1500)
  })
}
