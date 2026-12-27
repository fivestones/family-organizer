import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { askServer } from '../../../../../packages/data/src/powersync/server';
import { getPhotoKeys } from '../../../lib/photo-urls';

// A person's photo: a square of one of the phone's, kept in the three sizes the app draws faces at.

const SIZES = [64, 320, 1200];
const UPLOAD_WAIT_MS = 90_000;

/** The one chosen from the phone's photos, moved and scaled into a square. `null` when none was. */
export async function choosePhoto() {
  const { canceled, assets } = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  return canceled || !assets?.length ? null : assets[0];
}

/** Keeps a chosen photo with the family's files, and gives what a family member's `photoUrls` is to be. */
export async function uploadPhoto(device, memberId, { uri, width, height }) {
  const side = Math.min(width, height);
  const form = new FormData();
  form.append('scope', 'profile-photo');
  form.append('memberId', memberId);
  for (const size of SIZES) {
    const image = await ImageManipulator.manipulate(uri)
      .crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side })
      .resize({ width: size, height: size })
      .renderAsync();
    const file = await image.saveAsync({ format: SaveFormat.PNG });
    form.append(`file${size}`, { uri: file.uri, name: `avatar-${size}.png`, type: 'image/png' });
  }
  const { photoUrls } = await askServer(device, '/api/avatar-variants', { method: 'POST', body: form, waitMs: UPLOAD_WAIT_MS });
  return photoUrls;
}

/** Removes the files of a photo nobody has any more. One left behind does no harm. */
export async function forgetPhoto(device, photoUrls) {
  const keys = getPhotoKeys(photoUrls);
  if (keys.length > 0) await askServer(device, '/api/avatar-variants', { method: 'DELETE', body: { keys } }).catch(() => undefined);
}
