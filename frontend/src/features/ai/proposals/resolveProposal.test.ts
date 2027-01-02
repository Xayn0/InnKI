import { describe, expect, it } from 'vitest';
import type { AnnotationElement, ImageElement } from '@/features/canvas';
import { rect, sceneOf, stroke } from '../testing/fixtures';
import type { PendingProposal } from './PendingProposal';
import { toAcceptCommand, toPreviewItem, toPreviewItems } from './resolveProposal';

const image: ImageElement = {
  id: 'img-1',
  type: 'image',
  author: 'user',
  createdAt: 0,
  assetId: 'asset-1',
  x: 100,
  y: 120,
  width: 150,
  height: 100,
};

const annotation: AnnotationElement = {
  id: 'ann-1',
  type: 'annotation',
  author: 'ai',
  createdAt: 0,
  style: 'circle',
  color: 'ink.blue',
  x: 200,
  y: 140,
  width: 80,
  height: 40,
  scale: 1,
  note: 'Check',
  noteOffset: { x: 100, y: 0 },
};

describe('resolveProposal move scaling', () => {
  it('preserves resized image dimensions on preview and accept', () => {
    const movedImage: ImageElement = { ...image, x: 140, y: 160, width: 240, height: 160 };
    const proposal: PendingProposal = {
      id: 'move-img',
      kind: 'move',
      elements: [movedImage],
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const scene = sceneOf(image);

    const preview = toPreviewItem(proposal, scene);
    expect(preview?.elements[0]).toMatchObject({ x: 140, y: 160, width: 240, height: 160 });

    const command = toAcceptCommand([proposal], scene);
    expect(command).not.toBeNull();
    const after = command!.apply(scene);
    expect(after.elements[image.id]).toMatchObject({ x: 140, y: 160, width: 240, height: 160 });
  });

  it('preserves resized annotation geometry, scale, and noteOffset on preview and accept', () => {
    const movedAnnotation: AnnotationElement = {
      ...annotation,
      x: 220,
      y: 180,
      width: 160,
      height: 80,
      scale: 2,
      noteOffset: { x: 200, y: 0 },
    };
    const proposal: PendingProposal = {
      id: 'move-ann',
      kind: 'move',
      elements: [movedAnnotation],
      target: [{ id: annotation.id, x: annotation.x, y: annotation.y }],
    };
    const scene = sceneOf(annotation);

    const preview = toPreviewItem(proposal, scene);
    expect(preview?.elements[0]).toMatchObject({
      x: 220,
      y: 180,
      width: 160,
      height: 80,
      scale: 2,
      noteOffset: { x: 200, y: 0 },
    });

    const command = toAcceptCommand([proposal], scene);
    expect(command).not.toBeNull();
    const after = command!.apply(scene);
    expect(after.elements[annotation.id]).toMatchObject({
      x: 220,
      y: 180,
      width: 160,
      height: 80,
      scale: 2,
      noteOffset: { x: 200, y: 0 },
    });
  });

  it('shifts an overlay add proposal when its anchor target moves before accept', () => {
    const overlayStroke = stroke('ov-1', rect(120, 140, 40, 40));
    const proposal: PendingProposal = {
      id: 'add-overlay',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [overlayStroke],
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const draggedScene = sceneOf({ ...image, x: image.x + 50, y: image.y + 30 });
    const preview = toPreviewItem(proposal, draggedScene);
    expect(preview?.elements[0]).toMatchObject({ x: 170, y: 170 });

    const command = toAcceptCommand([proposal], draggedScene);
    const after = command!.apply(draggedScene);
    expect(after.elements['ov-1']).toMatchObject({ x: 170, y: 170 });
  });

  it('projects pending move before subsequent overlay add in toPreviewItems', () => {
    const movedImage: ImageElement = { ...image, x: image.x + 50, y: image.y + 30 };
    const moveProposal: PendingProposal = {
      id: 'move-img',
      kind: 'move',
      elements: [movedImage],
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const overlayStroke = stroke('ov-2', rect(120, 140, 40, 40));
    const overlayProposal: PendingProposal = {
      id: 'add-overlay',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [overlayStroke],
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const scene = sceneOf(image);

    const previews = toPreviewItems([moveProposal, overlayProposal], scene);
    expect(previews).toHaveLength(2);
    expect(previews[0]?.elements[0]).toMatchObject({ x: 150, y: 150 });
    expect(previews[1]?.elements[0]).toMatchObject({ x: 170, y: 170 });

    const command = toAcceptCommand([moveProposal, overlayProposal], scene);
    const after = command!.apply(scene);
    expect(after.elements[image.id]).toMatchObject({ x: 150, y: 150 });
    expect(after.elements['ov-2']).toMatchObject({ x: 170, y: 170 });
  });

  it('keeps an independently acceptable mark visible after an erase on the same target', () => {
    const eraseProposal: PendingProposal = {
      id: 'erase-img',
      kind: 'erase',
      elementIds: [image.id],
    };
    const markProposal: PendingProposal = {
      id: 'mark-img',
      kind: 'mark',
      element: annotation,
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const scene = sceneOf(image);

    const previews = toPreviewItems([eraseProposal, markProposal], scene);
    expect(previews.map((item) => item.proposalId)).toEqual(['erase-img', 'mark-img']);
  });

  it('preserves the previewed overlay position on Accept All when an erase precedes it', () => {
    const eraseProposal: PendingProposal = {
      id: 'erase-img',
      kind: 'erase',
      elementIds: [image.id],
    };
    const overlayStroke = stroke('ov-3', rect(120, 140, 40, 40));
    const overlayProposal: PendingProposal = {
      id: 'add-overlay',
      kind: 'add',
      data: { kind: 'markdown', markdown: '' },
      elements: [overlayStroke],
      target: [{ id: image.id, x: image.x, y: image.y }],
    };
    const draggedScene = sceneOf({ ...image, x: image.x + 50, y: image.y + 30 });

    const previews = toPreviewItems([eraseProposal, overlayProposal], draggedScene);
    expect(previews.find((item) => item.proposalId === 'add-overlay')?.elements[0]).toMatchObject({
      x: 170,
      y: 170,
    });

    const command = toAcceptCommand([eraseProposal, overlayProposal], draggedScene);
    const after = command!.apply(draggedScene);
    expect(after.elements[image.id]).toBeUndefined();
    expect(after.elements['ov-3']).toMatchObject({ x: 170, y: 170 });
  });
});
