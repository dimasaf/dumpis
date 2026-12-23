// @vitest-environment jsdom
import { render, fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Palette } from '../components/Controls'
it('names each swatch and identifies the current color without relying on tint', () => {
  const choose = vi.fn()
  const ui = render(<Palette value={1} choose={choose} />)
  expect(ui.getByRole('button', { name: 'Warm Sand' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(ui.getByRole('button', { name: 'Sage' }))
  expect(choose).toHaveBeenCalledWith(2)
})
