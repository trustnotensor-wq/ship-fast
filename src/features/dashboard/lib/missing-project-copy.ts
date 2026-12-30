/**
 * What the "project unavailable" screen says and offers.
 *
 * The generation view answers `null` for two indistinguishable reasons: the
 * session was deleted, or it is private and the viewer is not its owner (or
 * not signed in as the owner). The server deliberately does not say which, so
 * the copy must not claim deletion — the old "deleted while resetting the
 * public gallery" line told an owner their intact private site was gone.
 * A signed-out viewer is offered sign-in, which is how an owner gets it back.
 */
export type MissingProjectCopy = {
  eyebrow: string
  title: string
  body: string
  /** Offer "Sign in": the viewer may be the owner of a private site. */
  offerSignIn: boolean
}

export const missingProjectCopy = ({
  isSignedIn,
  canSignIn,
}: {
  isSignedIn: boolean
  /** Clerk is configured for this build, so signing in is possible. */
  canSignIn: boolean
}): MissingProjectCopy =>
  !isSignedIn && canSignIn
    ? {
        eyebrow: 'Sign in to view',
        title: 'This website is private or no longer available.',
        body: 'If you created it, sign in with the same account to open it again. Otherwise it may have been deleted.',
        offerSignIn: true,
      }
    : {
        eyebrow: 'Project unavailable',
        title: 'This website is private or no longer available.',
        body: isSignedIn
          ? 'It may belong to another account, or it may have been deleted. Check you are signed in with the account that created it, or start a new website.'
          : 'It may have been deleted. Start a new website from the home page.',
        offerSignIn: false,
      }
