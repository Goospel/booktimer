// 앱 공부 필기의 편집기 확장(설계 2026-12-21 §5.4) — 웹 필기와 같은 묶음(사본 web/extensions)에 사진 노드만 앱 판으로 바꿔 끼운다.
// 웹뷰(DOM 컴포넌트) 안에서만 import한다(금지 표 「필기 REQ-13 편집기 모듈은 웹뷰 폴더만」).
import type { Extensions } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

import { recallExtensions, type SlashSuggestion } from './web/extensions';
import { NoteImage } from './web/noteImage';

export type PhotoNotice = 'photo-locked';

const countPhotos = (doc: PMNode): number => {
  let n = 0;
  doc.descendants((node) => {
    if (node.type.name === NoteImage.name) n += 1;
  });
  return n;
};

/**
 * 앱 사진 노드 — 이름 · 토크나이저 · renderMarkdown은 물려받아 왕복이 지켜진다.
 * 사진은 보이지 않고(웹뷰가 Bearer로 이미지를 받지 않는다 — 비목표) 「사진」 자리표시로만 그린다. 넣기 · 지우기는 웹 몫이다.
 */
export const AppNoteImage = (notice: (k: PhotoNotice) => void) =>
  NoteImage.extend({
    // 사진 지키기 — 사진 노드 수를 줄이는 편집은 통째로 거부한다(앱에선 사진을 다시 넣을 길이 없다). load는 새 편집기라 이 거름망을 지나지 않는다
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) => {
            if (!tr.docChanged || countPhotos(tr.doc) >= countPhotos(tr.before)) return true;
            notice('photo-locked');
            return false;
          },
        }),
      ];
    },
    draggable: false,
    // HTML(붙여넣기)로는 사진이 들어오지 않는다 — ownImageSrc(window.location)를 부르지 않는다
    parseHTML: () => [],
    addNodeView: () => () => {
      // 자리표시 — 네트워크 0 · 그림 0 · 이모지 0. 차분한 면 위 짧은 글
      const dom = document.createElement('span');
      dom.className = 'note-photo';
      dom.setAttribute('role', 'img');
      dom.setAttribute('aria-label', '필기 사진 — 웹에서 볼 수 있어요');
      dom.setAttribute('contenteditable', 'false');
      dom.textContent = '사진';
      return { dom };
    },
  });

/** 웹 필기와 같은 확장 — 사진 노드만 앱 판으로 바꿔 끼운다(같은 자리 · 같은 이름 · 같은 마크다운). */
export const noteExtensions = (slash: SlashSuggestion, notice: (k: PhotoNotice) => void): Extensions =>
  recallExtensions(slash, { images: true }).map((e) => (e === NoteImage ? AppNoteImage(notice) : e));
