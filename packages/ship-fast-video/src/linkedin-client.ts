/**
 * LinkedIn video auto-post client.
 *
 * Full flow:
 * 1. Initialize upload → get pre-signed upload URLs
 * 2. PUT video binary chunks to pre-signed URLs
 * 3. Finalize upload with ETags
 * 4. Poll until video status is AVAILABLE
 * 5. Create the post with the video asset
 *
 * Requires env vars:
 *   LINKEDIN_ACCESS_TOKEN - OAuth2 access token (w_organization_social scope)
 *   LINKEDIN_PAGE_ID - LinkedIn organization page ID
 *
 * Token refresh is handled separately — the caller must ensure the token is valid.
 */

import { siteCtaLines } from './cta'

const LINKEDIN_API = 'https://api.linkedin.com/rest'
const LINKEDIN_VERSION = '202604' // Update quarterly

type LinkedInConfig = {
  accessToken: string
  pageId: string
}

type UploadInstruction = {
  firstByte: number
  lastByte: number
  uploadUrl: string
}

type InitializeUploadResponse = {
  value: {
    video: string // urn:li:video:...
    uploadToken: string
    uploadInstructions: UploadInstruction[]
    uploadUrlsExpireAt: number
  }
}

type VideoStatusResponse = {
  id: string
  status: 'WAITING_UPLOAD' | 'UPLOADING' | 'PROCESSING' | 'AVAILABLE' | 'FAILED'
  duration?: number
}

type CreatePostResponse = {
  id: string // post URN
}

function headers(config: LinkedInConfig): Record<string, string> {
  return {
    Authorization: `Bearer ${config.accessToken}`,
    'Linkedin-Version': LINKEDIN_VERSION,
    'X-Restli-Protocol-Version': '2.0.0',
    'Content-Type': 'application/json',
  }
}

/**
 * Post a video to a LinkedIn page.
 *
 * @param config - LinkedIn auth config
 * @param videoPath - Path to the MP4 file
 * @param title - Video title (shown in the post)
 * @param commentary - Post caption text
 * @returns The post URN on success
 */
export async function postVideoToLinkedIn(
  config: LinkedInConfig,
  videoBuffer: Buffer,
  commentary: string,
  title: string,
): Promise<string> {
  const orgUrn = `urn:li:organization:${config.pageId}`
  const fileSize = videoBuffer.length

  // Step 1: Initialize upload
  console.log(
    `📤 Initializing LinkedIn video upload (${(fileSize / 1024 / 1024).toFixed(1)}MB)...`,
  )
  const initRes = await fetch(
    `${LINKEDIN_API}/videos?action=initializeUpload`,
    {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: orgUrn,
          fileSizeBytes: fileSize,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      }),
    },
  )

  if (!initRes.ok) {
    const text = await initRes.text()
    throw new Error(
      `LinkedIn initializeUpload failed: ${initRes.status} ${text}`,
    )
  }

  const initData = (await initRes.json()) as InitializeUploadResponse
  const videoUrn = initData.value.video
  const uploadToken = initData.value.uploadToken
  const instructions = initData.value.uploadInstructions

  // Step 2: Upload binary chunks
  console.log(`📦 Uploading ${instructions.length} chunk(s)...`)
  const etags: string[] = []

  for (const inst of instructions) {
    const chunk = videoBuffer.subarray(inst.firstByte, inst.lastByte + 1)
    const putRes = await fetch(inst.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: new Uint8Array(chunk),
    })

    if (!putRes.ok) {
      const text = await putRes.text()
      throw new Error(`LinkedIn chunk upload failed: ${putRes.status} ${text}`)
    }

    const etag = putRes.headers.get('etag')
    if (!etag) throw new Error('LinkedIn chunk upload missing ETag header')
    etags.push(etag.replace(/^"|"$/g, ''))
  }

  // Step 3: Finalize upload
  console.log('🔒 Finalizing upload...')
  const finalizeRes = await fetch(
    `${LINKEDIN_API}/videos?action=finalizeUpload`,
    {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify({
        finalizeUploadRequest: {
          video: videoUrn,
          uploadToken,
          uploadedPartIds: etags,
        },
      }),
    },
  )

  if (!finalizeRes.ok) {
    const text = await finalizeRes.text()
    throw new Error(
      `LinkedIn finalizeUpload failed: ${finalizeRes.status} ${text}`,
    )
  }

  // Step 4: Poll until AVAILABLE
  console.log('⏳ Waiting for video processing...')
  const encodedUrn = videoUrn.replace(/:/g, '%3A')
  const maxPollAttempts = 60
  const pollIntervalMs = 5_000

  for (let attempt = 0; attempt < maxPollAttempts; attempt++) {
    await sleep(pollIntervalMs)
    const statusRes = await fetch(`${LINKEDIN_API}/videos/${encodedUrn}`, {
      headers: headers(config),
    })

    if (!statusRes.ok) {
      const text = await statusRes.text()
      throw new Error(
        `LinkedIn video status check failed: ${statusRes.status} ${text}`,
      )
    }

    const statusData = (await statusRes.json()) as VideoStatusResponse
    if (statusData.status === 'AVAILABLE') {
      console.log(`✅ Video processed (duration: ${statusData.duration}ms)`)
      break
    }
    if (statusData.status === 'FAILED') {
      throw new Error('LinkedIn video processing failed')
    }
    // Still processing — keep polling
  }

  // Step 5: Create the post
  console.log('📝 Creating LinkedIn post...')
  const postRes = await fetch(`${LINKEDIN_API}/posts`, {
    method: 'POST',
    headers: headers(config),
    body: JSON.stringify({
      author: orgUrn,
      commentary,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      content: {
        media: {
          title,
          id: videoUrn,
        },
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  })

  if (!postRes.ok) {
    const text = await postRes.text()
    throw new Error(`LinkedIn createPost failed: ${postRes.status} ${text}`)
  }

  const postData = (await postRes.json()) as CreatePostResponse
  const postUrn = postRes.headers.get('x-restli-id') ?? postData.id
  console.log(`✅ Posted to LinkedIn: ${postUrn}`)
  return postUrn
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ─── Caption generation ───────────────────────────────────

/**
 * Generate a LinkedIn caption from a generation's prompt and metadata.
 */
export function generateCaption(
  prompt: string,
  _siteUrl: string,
  brandName?: string,
  language?: string,
): string {
  const lines = [
    `🚀 New site generated with Ship Fast!`,
    '',
    brandName
      ? `"${brandName}" — built from a single prompt:`
      : 'Built from a single prompt:',
    `"${truncate(prompt, 120)}"`,
    '',
    ...siteCtaLines(language),
    '',
    '#ShipFast #NoCode #WebsiteBuilder #AIGeneration',
  ]
  return lines.join('\n')
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  return s.slice(0, max - 1) + '…'
}
