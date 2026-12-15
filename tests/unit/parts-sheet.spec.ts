import { describe, expect, it } from 'vitest';
import { cellsFromText, findColumns, rowsFrom, splitName } from '../../apps/web/src/utils/partsSheet';

const SHEET = `SL.NO	COMP NAME	Value
1	IC U1	 14pin ICBase +NE556N
2	DIODE	4007
3	Z DIODE	IN 4148
4	Z DIODE	IN 4742
5	TRANSISTOR	558B
6	POWER TRANSISTOR	TIP127+Aluminum heat sink
7	CAPACITOR	224
8	CAPACITOR	102
9	CAPACITOR	103
10	CAPACITOR	10 uF 63V
11	CAPACITOR	2.2UF 63V
12	RES	460 OHM 1W
13	RES	1K 1/2W
14	RES	560K 1/2W
15	RES	27K 1/2W
16	PBT connector 2.5mm	2pin`;
const read = (text: string) => {
  const cells = cellsFromText(text);
  return rowsFrom(cells, findColumns(cells));
};

describe('reading a parts list as people have it', () => {
  it('reads the sheet with SL.NO, COMP NAME and Value', () => {
    const rows = read(SHEET);
    expect(rows.map((r) => r.name)).toEqual([
      'IC U1 14pin ICBase +NE556N', 'Diode 4007', 'Z Diode IN 4148', 'Z Diode IN 4742', 'Transistor 558B', 'Power Transistor TIP127+Aluminum heat sink',
      'Capacitor 224', 'Capacitor 102', 'Capacitor 103', 'Capacitor 10 uF 63V', 'Capacitor 2.2UF 63V', 'Resistor 460 OHM 1W', 'Resistor 1K 1/2W', 'Resistor 560K 1/2W', 'Resistor 27K 1/2W',
      'PBT connector 2.5mm 2pin',
    ]);
    expect(rows[0].category).toBe('IC');
    expect(rows.every((r) => r.quantity === '')).toBe(true);
  });
  it('reads the same list without headings', () => expect(read(SHEET.split('\n').slice(1).join('\n')).map((r) => r.name)).toEqual(read(SHEET).map((r) => r.name)));
  it('reads a hospital list with quantity and unit', () =>
    expect(read('Medicine Name\tQty\tUnit\nBandage 4 inch\t50\tRoll\nSyringe 5ml\t1,200 nos\tNos\n\t\t\nTotal\t1250\t')).toEqual([
      { name: 'Bandage 4 inch', category: '', quantity: '50', unit: 'Roll' },
      { name: 'Syringe 5ml', category: '', quantity: '1200', unit: 'Nos' },
    ]));
  it('takes two columns without headings as name and quantity', () => expect(read('Gloves\t20\nMask\t35')[1]).toMatchObject({ name: 'Mask', quantity: '35' }));
  it('takes one column as names', () => expect(read('Gloves\nMask').map((r) => r.name)).toEqual(['Gloves', 'Mask']));
  it('uses the name above for joined cells', () => expect(read('Component\tValue\tQty\nCAPACITOR\t102\t1\n\t103\t2').map((r) => r.name)).toEqual(['Capacitor 102', 'Capacitor 103']));
  it('skips a title above the headings', () => expect(read('Control board parts\nItem\tQty\nFuse 2A\t3')).toEqual([{ name: 'Fuse 2A', category: '', quantity: '3', unit: '' }]));
  it('guesses the name when it does not know the heading', () => expect(read('Sl No\tSaamaan\tQty\n1\tFuse\t3')[0]).toMatchObject({ name: 'Fuse', quantity: '3' }));
  it('splits two things in one row', () => {
    expect(splitName('Power Transistor TIP127+Aluminum heat sink')).toEqual(['Power Transistor TIP127', 'Aluminum heat sink']);
    expect(splitName('Diode 4007')).toBeNull();
  });
});
