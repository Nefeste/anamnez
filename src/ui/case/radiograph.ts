// Один источник рисунка для просмотра в игре и подготовки веб-копий учебных снимков.
import { BONE_ASPECT } from '@/render/xray/boneGeometry';
import { recordBoneXray } from '@/render/xray/bones';
import { recordChestXray, XRAY_ASPECT } from '@/render/xray/chest';
import { chestFindingsOf, type ResultImage } from '@/state/caseView';

export function radiograph(image: Extract<ResultImage, { kind: 'bone' | 'xray' }>) {
  if (image.kind === 'bone') {
    return { record: (w: number) => recordBoneXray(w, image, image.seed), aspect: BONE_ASPECT[image.view] };
  }
  const f = chestFindingsOf(image);
  return { record: (w: number) => recordChestXray(w, f, image.seed), aspect: XRAY_ASPECT, sideMark: true };
}
