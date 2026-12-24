// Database and Cloudinary side of the season stage.
import { createAssetUpload, replaceAssetUpload } from '../services/assetService.js';
import { uploadAssetBuffer, uploadImageBuffer } from '../services/cloudinaryAssets.js';

const BACKGROUND_CATEGORY = 'cardTheme';

export function createSeasonStore({ Season, Asset, sdk }) {
  const uploader = ({ buffer, category, key, version }) => uploadAssetBuffer(sdk, buffer, { category, key, version });
  const backgroundInput = (code, buffer) => ({ category: BACKGROUND_CATEGORY, key: code, buffer, source: 'sync' });

  return {
    readSeasons: () => Season.find().lean(),

    async writeSeasons({ release, updates, missed }) {
      const set = (filter, $set, options = {}) => ({ updateOne: { filter, update: { $set }, ...options } });
      const operations = [
        // `value` is unique, so values that move to another season must be free before the updates.
        ...release.map((item) => set({ _id: item._id }, { value: item.value })),
        ...updates.map((item) => (item._id ? set({ _id: item._id }, item.set) : set({ code: item.code }, item.set, { upsert: true }))),
        ...missed.map((item) => set({ _id: item._id }, item.set)),
      ];
      if (operations.length) await Season.bulkWrite(operations, { ordered: true });
    },

    saveBackgroundState: (code, cardBackground) => Season.updateOne({ code }, { $set: { cardBackground } }),

    async uploadSprite(buffer, hash) {
      const { secureUrl } = await uploadImageBuffer(sdk, buffer, {
        public_id: `fifaaddict-${hash}`,
        folder: 'Fco-hub/season-sprites',
        overwrite: false,
        resource_type: 'image',
      });
      return secureUrl;
    },

    async readBackgroundAssets() {
      const assets = await Asset.find({ category: BACKGROUND_CATEGORY }).lean();
      return new Map(assets.map((asset) => {
        const active = asset.versions.find((item) => item.version === asset.activeVersion);
        return [asset.key, { source: active?.source, bytes: active?.bytes, archived: asset.status === 'archived' }];
      }));
    },

    createBackground: (code, buffer) => createAssetUpload(
      { ...backgroundInput(code, buffer), label: `Card background ${code}` },
      { repository: Asset, uploader }
    ),

    replaceBackground: (code, buffer) => replaceAssetUpload(backgroundInput(code, buffer), { repository: Asset, uploader }),
  };
}
