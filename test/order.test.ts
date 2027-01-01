import { describe, expect, it } from 'vitest';
import { arranged, moved } from '../src/ui/desk/order';

describe('the order of the sidebar', () => {
  const usual = ['today', 'week', 'month', 'done'];
  it('is the usual one until something was moved', () => expect(arranged(usual, [])).toEqual(usual));
  it('moves up, down and to the end', () => {
    expect(moved(usual, 'done', 'today', false)).toEqual(['done', 'today', 'week', 'month']);
    expect(moved(usual, 'today', 'month', true)).toEqual(['week', 'month', 'today', 'done']);
    expect(moved(usual, 'week', 'week', true)).toEqual(usual);
  });
  it('gives a new entry a place behind its usual neighbour', () => {
    expect(arranged(usual, ['done', 'today', 'month'])).toEqual(['done', 'today', 'week', 'month']);
    expect(arranged(usual, ['week', 'done'])).toEqual(['today', 'week', 'month', 'done']);
  });
  it('keeps the places of what is out of sight', () => {
    const all = arranged(['today', 'done'], ['done', 'week', 'today']);
    expect(all).toEqual(['done', 'week', 'today']);
  });
});
