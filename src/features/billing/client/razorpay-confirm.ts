import { captureLogRocketException } from '@/features/logrocket/client/logrocket-init'

export type RazorpaySubscriptionPaymentResponse = {
  razorpay_payment_id?: string
  razorpay_subscription_id?: string
  razorpay_signature?: string
}

type ConfirmedSubscription = {
  active: boolean
  pending?: boolean
  status: string
  planId: string
  providerSubscriptionId: string
}

type ConfirmResponse = {
  error?: string
  provider?: string
  subscription?: ConfirmedSubscription
}

export const confirmRazorpaySubscriptionPayment = async (
  token: string,
  response: RazorpaySubscriptionPaymentResponse,
): Promise<ConfirmedSubscription> => {
  const subscriptionId = response.razorpay_subscription_id
  const paymentId = response.razorpay_payment_id
  const signature = response.razorpay_signature

  if (!subscriptionId || !paymentId || !signature) {
    throw new Error('Razorpay payment confirmation is incomplete.')
  }

  const confirmResponse = await fetch('/api/payments/razorpay/confirm', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      subscriptionId,
      paymentId,
      signature,
    }),
  })
  const data = (await confirmResponse.json().catch((parseError: unknown) => {
    captureLogRocketException(
      parseError instanceof Error
        ? parseError
        : new Error('razorpay_confirm_json_parse_failed'),
      { tags: { surface: 'razorpay_confirm', stage: 'json_parse' } },
    )
    return {}
  })) as ConfirmResponse

  if (!confirmResponse.ok || !data.subscription) {
    throw new Error(data.error ?? 'Razorpay payment confirmation failed.')
  }

  // No manual refresh event: `useProStatus` subscribes to the live Convex
  // query `api.billing.getBillingOverview`, which re-runs automatically once
  // the confirmed subscription is written server-side.
  return data.subscription
}
