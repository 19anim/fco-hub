import { useMemo } from 'react';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { usePlayersByIdsQuery } from '../queries.js';
import { loadSquad, saveSquad } from '../squadHelpers.js';
import { SQUAD_PATH, fillLinkedSquad } from '../squadLink.js';
import { Button, EmptyState } from '../ui.jsx';
import * as I from '../Icons.jsx';
import { SquadBoard } from './SquadView.jsx';

const LINK_ERRORS = {
  damaged: {
    title: 'Không đọc được liên kết đội hình',
    body: 'Địa chỉ bị thiếu hoặc sai ký tự. Hãy nhờ người gửi sao chép lại liên kết.',
  },
  version: {
    title: 'Liên kết thuộc phiên bản mới hơn',
    body: 'Hãy tải lại trang để cập nhật rồi mở lại liên kết.',
  },
};

// A squad opened from a link. The visitor's own draft stays as it is until they ask to use this one.
export default function SquadLinkView({ link, onOpenDraft, onUsed }) {
  useDocumentMeta({
    title: 'Đội hình được chia sẻ',
    description: 'Xem đội hình FCOnline được chia sẻ bằng liên kết.',
    path: SQUAD_PATH,
  });
  const ids = useMemo(() => [...new Set(Object.values(link.cards || {}).map((card) => card.id))], [link]);
  const { data: players, isPlaceholderData, isError, refetch } = usePlayersByIdsQuery(ids);
  // Placeholder data holds the cards of the link that was open before.
  const isLoaded = Boolean(players) && !isPlaceholderData;
  const { squad, missing } = useMemo(
    () => (isLoaded && !link.error ? fillLinkedSquad(link, players) : { squad: null, missing: [] }),
    [isLoaded, link, players],
  );
  const openDraft = <Button variant="outline" size="sm" onClick={onOpenDraft}>Mở đội hình của tôi</Button>;

  function replaceDraft() {
    const hasDraft = Object.keys(loadSquad().bySlotId).length > 0;
    if (hasDraft && !window.confirm('Thay đội hình nháp hiện tại của bạn bằng đội hình này?')) return;
    saveSquad(squad);
    onUsed();
  }

  if (link.error) {
    return <div role="alert"><EmptyState icon={I.Alert} {...LINK_ERRORS[link.error]} action={openDraft} /></div>;
  }
  if (isError) {
    return (
      <div role="alert">
        <EmptyState
          icon={I.Alert}
          title="Không tải được cầu thủ"
          body="Máy chủ chưa trả lời. Liên kết vẫn dùng được, hãy thử lại sau ít phút."
          action={<Button variant="primary" size="sm" icon={I.Refresh} onClick={() => refetch()}>Thử lại</Button>}
        />
      </div>
    );
  }
  if (!squad) {
    return (
      <div className="fco-squad-share-loading" aria-live="polite">
        <I.Spinner size={20} className="fco-spin" /><span className="sr-only">Đang tải đội hình…</span>
      </div>
    );
  }
  if (!Object.keys(squad.bySlotId).length) {
    return (
      <div role="alert">
        <EmptyState
          icon={I.Alert}
          title="Các thẻ trong đội hình này không còn tồn tại"
          body="Dữ liệu cầu thủ đã thay đổi từ khi liên kết được tạo."
          action={openDraft}
        />
      </div>
    );
  }

  return (
    <SquadBoard
      squad={squad}
      readOnly
      title="Đội hình được chia sẻ"
      subtitle="Bạn đang xem đội hình từ một liên kết. Đội hình nháp của bạn vẫn giữ nguyên."
      actions={(
        <>
          {openDraft}
          <Button variant="primary" size="sm" icon={I.Check} onClick={replaceDraft}>Dùng đội hình này</Button>
        </>
      )}
      notice={missing.length > 0 && (
        <div className="fco-squad-link-notice" role="alert">
          <I.Alert size={16} />
          <span>Thẻ ở vị trí {missing.join(', ')} không còn tồn tại nên được để trống.</span>
        </div>
      )}
    />
  );
}
