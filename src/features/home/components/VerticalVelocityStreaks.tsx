const STREAK_COUNT = 30

export const VerticalVelocityStreaks = () => {
  return (
    <span className="prompt-power-lines" aria-hidden="true">
      {Array.from({ length: STREAK_COUNT }, (_, index) => (
        <span key={index} className="prompt-power-lines__line" />
      ))}
    </span>
  )
}
