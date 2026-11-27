import { editorRangeFor, mapOffsetAfterEdit, minimalTextEdit } from './text-edits';

describe('minimal DSL text edits', () => {
  it('returns null when the text is unchanged', () => {
    expect(minimalTextEdit('users {\n  id bigint pk\n}', 'users {\n  id bigint pk\n}')).toBeNull();
  });

  it('replaces only the changed column declaration', () => {
    const current = 'users {\n  id bigint pk\n  email varchar(255) nullable\n}';
    const next = 'users {\n  id bigint pk\n  email varchar(100) nullable\n}';
    const edit = minimalTextEdit(current, next);

    expect(edit).not.toBeNull();
    expect(current.slice(edit!.start, edit!.end)).toBe('255');
    expect(edit!.text).toBe('100');
    expect(editorRangeFor(current, edit!)).toEqual({
      startLineNumber: 3,
      startColumn: 17,
      endLineNumber: 3,
      endColumn: 20,
    });
  });

  it('maps cursor offsets through insertions and deletions', () => {
    const inserted = minimalTextEdit('abc', 'abXYZc')!;
    expect(mapOffsetAfterEdit(3, inserted)).toBe(6);
    expect(mapOffsetAfterEdit(2, inserted)).toBe(2);

    const removed = minimalTextEdit('abXYZc', 'abc')!;
    expect(mapOffsetAfterEdit(6, removed)).toBe(3);
    expect(mapOffsetAfterEdit(2, removed)).toBe(2);
  });
});
