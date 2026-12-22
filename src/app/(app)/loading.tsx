export default function Loading() {
  return (
    <div aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded-lg bg-line" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-line/70" />)}</div>
      <div className="h-56 rounded-xl bg-line/70" />
    </div>
  )
}
