import WorkspaceIcon from './WorkspaceIcon'

export default function EmptyTableRow({ columns, icon = 'document', children }) {
  return (
    <tr className="workspace-empty-row">
      <td colSpan={columns}>
        <div className="workspace-empty-content">
          <WorkspaceIcon name={icon} />
          <span>{children}</span>
        </div>
      </td>
    </tr>
  )
}
