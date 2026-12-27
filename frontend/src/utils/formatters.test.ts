import { describe, expect, it } from 'vitest';
import { lerCentavos } from './formatters';

describe('lerCentavos', () => {
  it('lê o valor como se escreve no Brasil', () => {
    for (const [texto, centavos] of [['1.200', 120000], ['1.234,56', 123456], ['R$ 99,90', 9990], ['99.90', 9990], ['0', 0], ['1200', 120000], ['1.234.567', 123456700]] as const) {
      expect(lerCentavos(texto), texto).toBe(centavos);
    }
  });
  it('recusa o que não dá para entender', () => {
    for (const texto of ['', 'abc', '1.2.3', '1,234,5', '-5', '12.3456', '0.500']) expect(lerCentavos(texto), texto).toBeNaN();
  });
});
