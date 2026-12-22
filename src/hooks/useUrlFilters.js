import { useSearchParams } from 'react-router-dom'

/** List filters that live in the address, so a reload or a shared link keeps them. */
export const useUrlFilters = () => {
  const [params, setParams] = useSearchParams()
  const set = (name, value) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(name, value)
        else next.delete(name)
        return next
      },
      { replace: true }
    )
  return { query: params.get('q') || '', status: params.get('status') || '', set }
}
