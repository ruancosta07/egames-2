import { slugify } from './slug.util.js';

describe('slugify', () => {
  it('normalizes Portuguese accents and spaces into lowercase slugs', () => {
    expect(slugify('Headset Gamer Redragon Zeus Pro')).toBe(
      'headset-gamer-redragon-zeus-pro',
    );
    expect(slugify('Teclado Mecânico Sem Fio - Edição Especial!')).toBe(
      'teclado-mecanico-sem-fio-edicao-especial',
    );
  });

  it('never returns an empty string for punctuation-only or whitespace inputs', () => {
    expect(slugify('!!!')).toBe('item');
    expect(slugify('   ')).toBe('item');
    expect(slugify('🎮')).toBe('item');
  });
});
