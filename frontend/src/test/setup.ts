import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// jsdom no implementa el scroll.
window.scrollTo = () => {}
Element.prototype.scrollIntoView = () => {}

// jsdom no implementa las ventanas modales de <dialog>.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
}

afterEach(() => {
  cleanup()
  window.location.hash = ''
})
