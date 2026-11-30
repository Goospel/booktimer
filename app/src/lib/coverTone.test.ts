import { Image } from 'expo-image';

import { coverColor } from '../theme/cover';
import { blurhashAverage, neutralWash, washOf } from '../theme/wash';
import { averageOf, coverWash } from './coverTone';

// 갈래만 잰다 — 색 값은 theme/wash.test.ts가 잠근다(lib 테스트에 hex 0 — REQ-54)

const photo = { title: '데미안', coverUrl: 'https://example.test/c.jpg' };

test('REQ-472 · 천 표지는 표지 색 씻김 · 사진 표지는 평균색 씻김', () => {
  expect(coverWash({ title: '데미안', coverUrl: null }, 'light', undefined)).toBe(washOf(coverColor('데미안'), 'light'));
  expect(coverWash({ title: '데미안', coverUrl: null }, 'dark', undefined)).toBe(washOf(coverColor('데미안'), 'dark'));
  const avg = blurhashAverage('0097?*')!;
  expect(coverWash(photo, 'light', avg)).toBe(washOf(avg, 'light'));
});

test('REQ-472 · 사진 표지인데 평균색을 못 구하면(null) · 아직이면(undefined) 바탕 색조 씻김 — 제목 색으로 물러나지 않는다', () => {
  expect(coverWash(photo, 'light', null)).toBe(neutralWash('light'));
  expect(coverWash(photo, 'dark', null)).toBe(neutralWash('dark'));
  expect(coverWash(photo, 'light', undefined)).toBe(neutralWash('light'));
  expect(coverWash(photo, 'light', null)).not.toBe(washOf(coverColor('데미안'), 'light'));
  expect(coverWash(null, 'light', undefined)).toBe(neutralWash('light'));
});

test('REQ-472 · averageOf — 블러해시 1×1의 DC · 실패 · null · 깨진 글은 null · 같은 주소는 한 번만 묻는다', async () => {
  const gen = jest.spyOn(Image, 'generateBlurhashAsync');
  gen.mockResolvedValueOnce('0097?*');
  await expect(averageOf('https://a.test/1.jpg')).resolves.toBe(blurhashAverage('0097?*'));
  expect(gen).toHaveBeenLastCalledWith('https://a.test/1.jpg', [1, 1]);
  await expect(averageOf('https://a.test/1.jpg')).resolves.toBe(blurhashAverage('0097?*'));
  expect(gen).toHaveBeenCalledTimes(1);
  gen.mockRejectedValueOnce(new Error('load failed'));
  await expect(averageOf('https://a.test/2.jpg')).resolves.toBeNull();
  gen.mockResolvedValueOnce(null);
  await expect(averageOf('https://a.test/3.jpg')).resolves.toBeNull();
  gen.mockResolvedValueOnce('00');
  await expect(averageOf('https://a.test/4.jpg')).resolves.toBeNull();
});
