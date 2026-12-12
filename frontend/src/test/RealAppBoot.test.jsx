import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../App';

describe('Real Unmocked App Boot', () => {
  it('mounts App without crashing and renders Welcome Intro on initial load', () => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(screen.getByText('Welcome to Luffy AI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /skip intro/i })).toBeInTheDocument();
  });
});
