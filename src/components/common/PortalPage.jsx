/** Frame of a plain page: one title, one column. */
export const PortalPage = ({ title, description = null, action = null, children }) => (
  <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-h1 font-semibold">{title}</h1>
        {description && <p className="mt-1 text-sm text-salvus-text-secondary">{description}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
)

export default PortalPage
