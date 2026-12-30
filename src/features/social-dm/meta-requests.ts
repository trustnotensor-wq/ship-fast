export const IG_BASE = 'https://graph.instagram.com/v21.0'
export const FB_BASE = 'https://graph.facebook.com/v21.0'
export const IG_LINK_URL = 'https://ship-fast.ai/go/ig?via=dm'
export const FB_LINK_URL = 'https://ship-fast.ai/go/fb?via=dm'

export type GraphRequest = { path: string; body: Record<string, unknown> }

const webUrlButton = (url: string) => ({
  type: 'web_url',
  url,
  title: 'Get my link',
})

export const igPublicReply = (commentId: string): GraphRequest => ({
  path: `/${commentId}/replies`,
  body: { message: 'Check your DMs 📩' },
})

export const igPrivateReply = (
  igUserId: string,
  commentId: string,
): GraphRequest => ({
  path: `/${igUserId}/messages`,
  body: {
    recipient: { comment_id: commentId },
    message: {
      text: "Hey! Reply LINK here 👇 and I'll send your free Ship Fast link.",
    },
  },
})

export const igLinkTemplate = (
  igUserId: string,
  igsid: string,
): GraphRequest => ({
  path: `/${igUserId}/messages`,
  body: {
    recipient: { id: igsid },
    message: {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'generic',
          elements: [
            {
              title: 'Your free Ship Fast link',
              buttons: [webUrlButton(IG_LINK_URL)],
            },
          ],
        },
      },
    },
  },
})

export const igLinkText = (igUserId: string, igsid: string): GraphRequest => ({
  path: `/${igUserId}/messages`,
  body: {
    recipient: { id: igsid },
    message: { text: `Here's your free Ship Fast link 👇 ${IG_LINK_URL}` },
  },
})

export const igFollowFirst = (
  igUserId: string,
  igsid: string,
): GraphRequest => ({
  path: `/${igUserId}/messages`,
  body: {
    recipient: { id: igsid },
    message: {
      text: "Follow us first, then reply LINK again and it's yours 🙌",
    },
  },
})

export const fbPublicReply = (commentId: string): GraphRequest => ({
  path: `/${commentId}/comments`,
  body: { message: 'Check your inbox 📩' },
})

export const fbPrivateReply = (
  pageId: string,
  commentId: string,
): GraphRequest => ({
  path: `/${pageId}/messages`,
  body: {
    recipient: { comment_id: commentId },
    message: {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: "Here's your free Ship Fast link 👇",
          buttons: [webUrlButton(FB_LINK_URL)],
        },
      },
    },
  },
})
