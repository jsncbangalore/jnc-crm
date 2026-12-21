import { describe, it, expect } from 'vitest';
import { capacitance, resistance, partNumber, packageOf, partKey, matchPart, suggestName, kindOf } from '../../apps/api/src/inventory/part-match.util';

describe('part values in one form', () => {
  it('capacitance from units and from the 3-digit code', () => {
    expect(capacitance('100nF/50V')).toBe(100000);
    expect(capacitance('10uF 63V')).toBe(10_000_000);
    expect(capacitance('2.2UF 63V')).toBe(2_200_000);
    expect(capacitance('0.47uF')).toBe(470000);
    expect(capacitance('220pF')).toBe(220);
    expect(capacitance('224')).toBe(220000);
    expect(capacitance('102')).toBe(1000);
    expect(capacitance('103')).toBe(10000);
    expect(capacitance('1nF')).toBe(capacitance('102'));
  });
  it('resistance in the ways people write it', () => {
    expect(resistance('10K')).toBe(10000);
    expect(resistance('4K7')).toBe(4700);
    expect(resistance('2K26')).toBe(2260);
    expect(resistance('120E')).toBe(120);
    expect(resistance('1K5')).toBe(1500);
    expect(resistance('460 OHM')).toBe(460);
    expect(resistance('560K')).toBe(560000);
    expect(resistance('698E')).toBe(698);
  });
  it('part numbers in one spelling', () => {
    expect(partNumber('IN 4148', 'zener')).toBe('1N4148');
    expect(partNumber('4007', 'diode')).toBe('1N4007');
    expect(partNumber(' 14pin ICBase +NE556N', 'ic')).toBe('NE556N');
    expect(partNumber('TIP127+Aluminum heat sink', 'transistor')).toBe('TIP127');
    expect(partNumber('MMBT2222A', 'transistor')).toBe('MMBT2222A');
    expect(partNumber('SN65HVD1785/SN75176', 'ic')).toBe('SN65HVD1785');
  });
  it('packages in one spelling', () => {
    expect(packageOf('SOIC08')).toBe('SOIC8');
    expect(packageOf('SOT23 - 03PIN')).toBe('SOT23');
    expect(packageOf('D2-PACK')).toBe('D2PAK');
    expect(packageOf('0805')).toBe('0805');
    expect(packageOf('DIP08')).toBe('DIP8');
  });
  it('kind from the words, the board reference or the value', () => {
    expect(kindOf('10K', 'R1,R4')).toBe('resistor');
    expect(kindOf('100nF/50V', 'C1')).toBe('capacitor');
    expect(kindOf('IN 4742', '', 'Z DIODE')).toBe('zener');
    expect(kindOf('HFD27-012-S', 'RLY1,RLY2')).toBe('relay');
    expect(kindOf('PWR - LED', 'D13')).toBe('led');
  });
});

describe('a list line against the inventory', () => {
  const items = [
    { id: 'a', name: 'Capacitor 100nF 50V 0805', skuCode: 'CAP-0001', category: 'Capacitor', packageType: '0805' },
    { id: 'b', name: '1N4148 switching diode', skuCode: 'DIO-0001', category: 'Diode' },
    { id: 'c', name: 'Resistor 4K7 0805', skuCode: 'RES-0001', category: 'Resistor', packageType: '0805' },
    { id: 'd', name: 'Resistor 4K7 1206', skuCode: 'RES-0002', category: 'Resistor', packageType: '1206' },
    { id: 'e', name: 'NE556N timer', skuCode: 'IC-0001', category: 'IC' },
  ];
  it('finds the same part written another way', () => {
    expect(matchPart({ reference: 'C1,C3', value: '100nF/50V', package: '0805' }, items)).toMatchObject({ status: 'found', id: 'a' });
    expect(matchPart({ name: 'Z DIODE', value: 'IN 4148' }, items)).toMatchObject({ status: 'found', id: 'b' });
    expect(matchPart({ name: 'IC U1', value: ' 14pin ICBase +NE556N' }, items)).toMatchObject({ status: 'found', id: 'e' });
    expect(matchPart({ reference: 'R35', value: '4K7', package: '0805' }, items)).toMatchObject({ status: 'found', id: 'c' });
    expect(matchPart({ value: 'DIO-0001' }, items)).toMatchObject({ status: 'found', id: 'b' });
  });
  it('asks when it cannot be sure', () => {
    expect(matchPart({ reference: 'R35', value: '4K7' }, items)).toMatchObject({ status: 'maybe' });
    expect(matchPart({ reference: 'R35', value: '4K7', package: '2512' }, items)).toMatchObject({ status: 'maybe' });
  });
  it('says new when nothing is alike, with a tidy name', () => {
    expect(matchPart({ reference: 'C10', value: '220pF', package: '0805' }, items)).toEqual({ status: 'new' });
    expect(suggestName(partKey({ reference: 'C10', value: '220pF', package: '0805' }), '220pF')).toBe('Capacitor 220pF 0805');
    expect(suggestName(partKey({ name: 'RES', value: '560K 1/2W' }), '')).toBe('Resistor 560K 1/2W');
  });
});
