
import { StatusChip } from '../../../shared/components';

// Demonstration records only
const reports = [
  {
    id: 'REP-001',
    category: 'Unsafe driving',
    submittedBy: 'Passenger A',
    date: '17 Dec 2026',
    status: 'open',
  },
  {
    id: 'REP-002',
    category: 'Harassment',
    submittedBy: 'Passenger B',
    date: '17 Dec 2026',
    status: 'in_review',
  },
  {
    id: 'REP-003',
    category: 'Vehicle issue',
    submittedBy: 'Passenger C',
    date: '16 Dec 2026',
    status: 'resolved',
  },
  {
    id: 'REP-004',
    category: 'Other',
    submittedBy: 'Passenger D',
    date: '16 Dec 2026',
    status: 'open',
  },
];

export default function RecentSafetyReports() {
  return (
    <div className="ops-table-wrap">
      <table className="ops-table">
        <thead>
          <tr>
            <th>Report ID</th>
            <th>Category</th>
            <th>Submitted By</th>
            <th>Date</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {reports.map((report) => (
            <tr key={report.id}>
              <td>{report.id}</td>
              <td>{report.category}</td>
              <td>{report.submittedBy}</td>
              <td>{report.date}</td>
              <td>
                <StatusChip
                  entity="report"
                  status={report.status}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
