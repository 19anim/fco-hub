// Badge sprite of a season as sent to the client.
export function toSeasonSprite(season) {
  if (!season) return null;
  // Our copy of the image fits the stored position only while both come from the same source sheet.
  const hasOwnImage = season.spriteImageUrl && season.spriteImageSource === season.spriteUrl;
  return {
    className: season.className,
    spriteUrl: season.spriteUrl,
    imageUrl: hasOwnImage ? season.spriteImageUrl : '',
    backgroundPosition: season.backgroundPosition,
    backgroundSize: season.backgroundSize,
    width: season.width,
    height: season.height,
  };
}
