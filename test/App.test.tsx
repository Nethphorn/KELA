import { describe, expect, it } from '@jest/globals'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { App } from '../src/App'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App routing', () => {
  it('redirects / to the lessons page', () => {
    renderAt('/')
    expect(screen.getByText(/Today's Quests/)).toBeTruthy()
  })

  it('redirects removed routes to the lessons page', () => {
    renderAt('/subjects')
    expect(screen.getByText(/Today's Quests/)).toBeTruthy()
  })

  it('keeps the progress page', () => {
    renderAt('/progress')
    expect(screen.getByText('Progress Tracker')).toBeTruthy()
  })

  it('no longer offers Home, Subjects or Avatar Studio in the nav', () => {
    renderAt('/lessons')
    expect(screen.queryByText('Home')).toBeNull()
    expect(screen.queryByText('Subjects')).toBeNull()
    expect(screen.queryByText('Avatar Studio')).toBeNull()
    expect(screen.getByText('Progress')).toBeTruthy()
  })
})
