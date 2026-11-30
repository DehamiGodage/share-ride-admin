import { useState } from 'react';
import { DataTable, FilterBar, KpiCard, StatusChip, Tabs, toQuery } from '../../shared/components';
import useListQuery from '../../shared/hooks/useListQuery';
import { formatDate } from '../../shared/utils/format';
import useListUrlState from '../../shared/hooks/useListUrlState';



const FIELDS = [
  { key: 'role', label: 'Role', type: 'select', options: [{ value: 'passenger', label: 'Passenger' }, { value: 'driver', label: 'Driver' }] },
  { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }] },
  { key: 'joined', label: 'Registered', type: 'daterange' },
  { key: 'rating', label: 'Rating', type: 'range', min: 1, max: 5 },
];

export default function KitCheck() {
 const { tab, search, filters, setTab, setSearch, setFilters } = useListUrlState(FIELDS, { defaultTab: 'all' });


  const list = useListQuery('/admin/users', {
    params: { tab, ...toQuery(FIELDS, filters) },
    search,
    initialSort: { key: 'joinedAt', dir: 'desc' },
    refreshMs: 30000,
  });

  const tabs = [
    { key: 'all', label: 'All', count: list.counts.all },
    { key: 'passengers', label: 'Passengers', count: list.counts.passengers },
    { key: 'drivers', label: 'Drivers', count: list.counts.drivers },
    { key: 'suspended', label: 'Suspended', count: list.counts.suspended },
  ];

  const columns = [
    { key: 'id', header: 'ID', sortable: true },
    { key: 'name', header: 'Name', sortable: true },
    { key: 'email', header: 'Email' },
    { key: 'status', header: 'Status', sortable: true, render: (r) => <StatusChip entity="user" status={r.status} /> },
    { key: 'rating', header: 'Rating', sortable: true },
    { key: 'joinedAt', header: 'Joined', sortable: true, render: (r) => formatDate(r.joinedAt) },
    { key: 'actions', header: '', render: (r) => <button className="btn" onClick={() => console.log('Suspend clicked', r.id)}>Suspend</button> },
  ];

  return (
    <>
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <KpiCard label="Registered users" value="1,248" change={12.5} spark={[3, 5, 4, 8, 9, 12, 11]} />
        <KpiCard label="Cancellation rate" value="8.2%" change={-1.4} invert spark={[9, 8.8, 8.5, 8.2]} />
        <KpiCard label="Open reports" value="9" hint="3 high priority" tone="warning" onClick={() => console.log('open reports')} />
        <KpiCard label="Active SOS" value="2" tone="danger" pulse onClick={() => console.log('open SOS')} />
        <KpiCard label="Loading card" loading />
        <KpiCard label="Failed card" error="x" onRetry={() => console.log('retry')} />
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      <FilterBar
        search={search} onSearchChange={setSearch} searchPlaceholder="Search name or user ID"
        fields={FIELDS} values={filters} onChange={setFilters}
        extra={<button className="btn">Export CSV</button>}
      />
      <DataTable {...list.tableProps} columns={columns} rowKey="id"
        onRowClick={(row) => console.log('Row opened', row.id)}
        emptyTitle="No users match these filters" />
    </>
  );
}