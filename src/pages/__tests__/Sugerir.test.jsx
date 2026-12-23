import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const sendSuggestion = vi.fn();
vi.mock('@/api/suggestions', () => ({ sendSuggestion: (...args) => sendSuggestion(...args) }));
import Sugerir from '../Sugerir';

const fill = () => {
  render(<MemoryRouter><Sugerir /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText(/Qual é a notícia/), { target: { value: 'O trem parou' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar sugestão' }));
};

describe('Sugira uma notícia', () => {
  it('sends and thanks', async () => {
    sendSuggestion.mockResolvedValueOnce();
    fill();
    expect(await screen.findByText('Recebido, obrigado!')).toBeTruthy();
    expect(sendSuggestion).toHaveBeenCalledWith({ message: 'O trem parou', link: '' });
  });
  it('on failure keeps the text and offers e-mail', async () => {
    sendSuggestion.mockRejectedValueOnce(new Error('no table'));
    fill();
    const link = await screen.findByRole('link', { name: 'Mande por e-mail' });
    expect(decodeURIComponent(link.getAttribute('href'))).toContain('O trem parou');
    expect(screen.getByLabelText(/Qual é a notícia/).value).toBe('O trem parou');
  });
});
