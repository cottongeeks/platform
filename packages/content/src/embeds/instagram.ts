import { Option } from 'effect'
import { defineEmbed } from '../embeds.ts'

// Instagram also shares links with the author's username before /p/ or /reel/.
// Only the post path belongs in the widget, not the share or carousel parameters.
export const instagram = defineEmbed<string>({
  name: 'Instagram post',
  match: url => {
    if (url.hostname !== 'www.instagram.com' && url.hostname !== 'instagram.com')
      return Option.none()
    const path = /^\/(?:[\w.]+\/)?((?:p|reel)\/[\w-]+)\/?$/.exec(url.pathname)?.[1]
    return path ? Option.some(`https://www.instagram.com/${path}/`) : Option.none()
  },
  // Instagram's embed.js replaces the blockquote and sizes the post to its caption.
  render: permalink =>
    `<blockquote class="instagram-media" data-instgrm-permalink="${permalink}" data-instgrm-captioned data-instgrm-version="14"></blockquote>
<script async src="https://www.instagram.com/embed.js"></script>`,
})
