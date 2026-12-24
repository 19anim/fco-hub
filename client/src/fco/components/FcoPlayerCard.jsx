import { cleanName, statColor } from '../helpers.js';
import { getCardThemeForPlayer } from '../cardThemes.js';
import { getSeasonSprite } from '../seasonSprites.js';
import { useAssets } from '../assets/AssetProvider.jsx';
import { normalizeUpgradeLevel } from '../upgradeHelpers.js';
import LevelBadge from './LevelBadge.jsx';
import { getClubCrest, getLeagueLogo, getNationFlag } from '../flagAssets.js';
import { getTacticSummary, getTendencyBadges } from '../tacticInstructions.js';

function getPlayerImage(player) {
  return player?.imageUrl || player?.avatar || '';
}

function getFlagItems(player, flags) {
  if (Array.isArray(flags)) return flags.filter(Boolean);
  return [
    player?.nation ? { key: 'nation', label: player.nation, img: getNationFlag(player.nation) } : null,
    player?.league ? { key: 'league', label: player.league, img: getLeagueLogo(player.league) } : null,
    player?.club ? { key: 'club', label: player.club, img: getClubCrest(player.club) } : null,
  ].filter(Boolean);
}

export function FcoPlayerCard({
  player,
  theme: themeProp,
  ovr,
  pos,
  salary,
  grade,
  flags,
  variant = 'squad',
  className = '',
  onClick,
  title,
}) {
  const { getAssetUrl } = useAssets();
  const theme = themeProp || getCardThemeForPlayer(player, getAssetUrl);
  const seasonSprite = player ? getSeasonSprite(player.season, getAssetUrl) : null;
  const rawGrade = Math.trunc(Number(grade ?? player?.upgradeLevel));
  const safeGrade = rawGrade === 0 ? 0 : normalizeUpgradeLevel(grade ?? player?.upgradeLevel);
  const displayedOvr = ovr ?? player?.ovr ?? 0;
  const displayedPos = pos || player?.primaryPos || '';
  const displayedSalary = salary ?? player?.salary;
  const playerName = cleanName(player?.name);
  const playerImage = getPlayerImage(player);
  const flagItems = getFlagItems(player, flags);
  const tacticSummary = player?.instructions ? getTacticSummary(displayedPos, player.instructions) : [];
  const tendencyBadges = player ? getTendencyBadges(player.tendency) : { red: null, blue: null };
  const Root = onClick ? 'button' : 'div';

  return (
    <Root
      type={onClick ? 'button' : undefined}
      className={[
        'player-card',
        player ? 'has-player' : '',
        'fc-card',
        theme.className,
        `fc-card--${variant}`,
        className,
      ].filter(Boolean).join(' ')}
      style={{
        '--fco-card-theme-bg': theme.backgroundImage ? `url(${theme.backgroundImage})` : undefined,
        '--fco-card-ovr-color': statColor(displayedOvr),
      }}
      onClick={onClick}
      title={title || playerName}
    >
      {theme.backgroundImage ? (
        <img className="card-bg-img fc-bg" src={theme.backgroundImage} alt="" draggable="false" />
      ) : (
        <span className="card-bg-img fc-bg" aria-hidden="true" />
      )}

      <span className="card-ovr fc-ovr">{displayedOvr}</span>
      <span className="card-pos-label fc-pos">{displayedPos}</span>

      {tacticSummary.length > 0 && (
        <span className="fc-tactic-box" aria-hidden="true">
          {tacticSummary.map((entry) => (
            <span
              key={entry.categoryCode}
              className="fc-tactic-box-entry"
              style={{ '--fco-tactic-entry-color': entry.colorHex }}
            >
              {entry.categoryCode}
              <b>{entry.level}</b>
            </span>
          ))}
        </span>
      )}

      {tendencyBadges.red && (
        <span className="fc-tendency-house fc-tendency-house--red" aria-hidden="true">{tendencyBadges.red}</span>
      )}
      {tendencyBadges.blue && (
        <span className="fc-tendency-house fc-tendency-house--blue" aria-hidden="true">{tendencyBadges.blue}</span>
      )}
      <span
        className={`fc-salary${displayedSalary ? '' : ' is-empty'}`}
        aria-label={displayedSalary ? `Salary ${displayedSalary}` : undefined}
      >
        <svg className="hexagon-svg" viewBox="0 0 17 17" aria-hidden="true" focusable="false">
          <path
            fillRule="evenodd"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="butt"
            strokeLinejoin="miter"
            fill="none"
            d="M8.5,16.5 L0.5,13 L0.5,4 L8.5,0.5 L16.5,4 L16.5,13 L8.5,16.5 Z"
          />
        </svg>
        <span className="pay-number">{displayedSalary || ''}</span>
      </span>

      <span className="card-player-media fc-player-media">
        {playerImage ? <img src={playerImage} alt="" draggable="false" /> : <span className="fc-player-media-placeholder" aria-hidden="true" />}
      </span>

      <span className="fc-grade" aria-label={`Reinforce ${safeGrade}`}>
        <LevelBadge level={safeGrade} scale={0.19} />
      </span>

      <span className="card-player-name fc-name-area">
        <span className="fc-name">
          {seasonSprite && (
            <i
              className="fc-season-badge"
              aria-hidden="true"
              style={{
                backgroundImage: `url(${seasonSprite.spriteUrl})`,
                backgroundPosition: seasonSprite.backgroundPosition,
                backgroundSize: seasonSprite.backgroundSize,
              }}
            />
          )}
          <span>{playerName}</span>
        </span>
        <span className="card-flags fc-flags">
          {flagItems.map((flag) => (
            <span className="fc-flag" key={flag.key || flag.label} title={flag.label}>
              {flag.img ? <img src={flag.img} alt="" /> : <span>{String(flag.label || '').slice(0, 2).toUpperCase()}</span>}
            </span>
          ))}
        </span>
      </span>
    </Root>
  );
}
