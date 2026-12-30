import { useReferralCapture } from '@/features/referrals/hooks/useReferralCapture'
import { useDubAttributionCapture } from '@/features/partners/hooks/useDubAttributionCapture'
import { useWhopAffiliateCapture } from '@/features/partners/hooks/useWhopAffiliateCapture'
import { useUtmCapture } from '@/features/attribution/hooks/useUtmCapture'

export function useAcquisitionCapture(): void {
  useReferralCapture()
  useDubAttributionCapture()
  useWhopAffiliateCapture()
  useUtmCapture()
}
