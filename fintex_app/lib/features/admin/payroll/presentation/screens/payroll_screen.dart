import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_loading_widget.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';

class PayrollScreen extends StatefulWidget {
  final AdminClientItem client;
  final bool isDe;

  const PayrollScreen({
    super.key,
    required this.client,
    required this.isDe,
  });

  @override
  State<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends State<PayrollScreen> {
  bool _loading = true;
  bool _busy = false;
  Map<String, dynamic>? _record;
  Map<String, dynamic> _counts = {};

  String? _area; // 'immediate_notification' | 'new_employee' | 'timesheets' | 'existing_employees'
  String? _selectedEmpId;
  String? _selectedItemId;

  final TextEditingController _activityCtrl = TextEditingController();
  final TextEditingController _persNoCtrl = TextEditingController();
  final TextEditingController _askCtrl = TextEditingController();

  bool get _de => widget.isDe;
  String _t(String en, String de) => _de ? de : en;

  String get _clientKey {
    final numStr = widget.client.clientNumber.trim();
    if (numStr.isNotEmpty) return numStr;
    return widget.client.id;
  }

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  @override
  void dispose() {
    _activityCtrl.dispose();
    _persNoCtrl.dispose();
    _askCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadData() async {
    setState(() => _loading = true);
    final res = await ApiService.getAdminPayrollDetail(_clientKey);
    if (!mounted) return;
    if (res != null && res['record'] is Map) {
      setState(() {
        _record = Map<String, dynamic>.from(res['record'] as Map);
        _counts = res['counts'] is Map ? Map<String, dynamic>.from(res['counts'] as Map) : {};
        _loading = false;
      });
    } else {
      setState(() {
        _record = null;
        _loading = false;
      });
    }
  }

  List<Map<String, dynamic>> _listOfMaps(dynamic raw) {
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  Future<void> _runAction(
    String itemId,
    String action, {
    Map<String, dynamic>? checklist,
    String? queryText,
  }) async {
    if (_busy) return;
    setState(() => _busy = true);
    final res = await ApiService.postAdminPayrollItemAction(_clientKey, itemId, {
      'action': action,
      if (checklist != null) 'checklist': checklist,
      if (queryText != null) 'query_text': queryText,
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (res['ok'] == true) {
      await _loadData();
      if (!mounted) return;
      AppSnackbar.success(
        context,
        action == 'done'
            ? _t('Marked as Done', 'Als erledigt markiert')
            : _t('Updated successfully', 'Erfolgreich aktualisiert'),
      );
    } else {
      AppSnackbar.error(
        context,
        res['error']?.toString() ?? _t('Action failed', 'Aktion fehlgeschlagen'),
      );
    }
  }

  void _syncControllersForItem(Map<String, dynamic> item) {
    final cl = item['checklist'] is Map ? Map<String, dynamic>.from(item['checklist'] as Map) : <String, dynamic>{};
    _activityCtrl.text = (cl['activity_code_1_5'] ?? '').toString();
    _persNoCtrl.text = (cl['personnel_no'] ?? '').toString();
    _askCtrl.clear();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: AppColors.textPrimary, size: 18),
          onPressed: () {
            if (_selectedItemId != null) {
              setState(() => _selectedItemId = null);
            } else if (_selectedEmpId != null) {
              setState(() => _selectedEmpId = null);
            } else if (_area != null) {
              setState(() => _area = null);
            } else {
              Navigator.of(context).pop();
            }
          },
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _t('Payroll', 'Lohnbuchhaltung'),
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w700),
            ),
            Text(
              '${widget.client.clientNumber} · ${widget.client.name}',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.w500),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _loading ? null : _loadData,
            icon: const Icon(Icons.refresh_rounded, color: AppColors.textPrimary),
          ),
        ],
      ),
      body: _loading
          ? AppLoadingWidget.center()
          : _record == null
              ? Center(
                  child: Text(
                    _t('No payroll data found.', 'Keine Lohndaten gefunden.'),
                    style: const TextStyle(color: AppColors.textSecondary),
                  ),
                )
              : _buildBody(),
    );
  }

  Widget _buildBody() {
    if (_area == null) return _buildAreaTiles();
    if (_selectedItemId != null) {
      final items = _listOfMaps(_record!['items']);
      final item = items.firstWhere((i) => i['id']?.toString() == _selectedItemId, orElse: () => items.first);
      return _buildItemDetail(item);
    }
    if (_area == 'existing_employees') {
      if (_selectedEmpId != null) return _buildEmployeeDetail(_selectedEmpId!);
      return _buildEmployeesList();
    }
    return _buildAreaItemsList(_area!);
  }

  Widget _buildAreaTiles() {
    final emps = _listOfMaps(_record!['employees']);
    final activeCount = emps.where((e) => e['status'] == 'Active').length;
    final immCount = (_counts['immediate_notification'] as num?)?.toInt() ?? 0;
    final immUrgent = _counts['immediate_urgent'] == true;
    final newCount = (_counts['new_employee'] as num?)?.toInt() ?? 0;
    final tsCount = (_counts['timesheets'] as num?)?.toInt() ?? 0;
    final tsUrgent = _counts['timesheets_urgent'] == true;
    final exCount = (_counts['existing_employees'] as num?)?.toInt() ?? 0;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _tileCard(
          icon: Icons.bolt_rounded,
          iconBg: const Color(0xFFFEF3C7),
          iconColor: const Color(0xFFD97706),
          title: _t('Immediate notification', 'Sofortmeldung'),
          subtitle: _t('Report new staff before work starts', 'Vor Arbeitsaufnahme melden'),
          openCount: immCount,
          urgent: immUrgent,
          onTap: () => setState(() => _area = 'immediate_notification'),
        ),
        const SizedBox(height: 12),
        _tileCard(
          icon: Icons.person_add_rounded,
          iconBg: AppColors.blueBox,
          iconColor: AppColors.blueIcon,
          title: _t('New employee', 'Neuer Mitarbeiter'),
          subtitle: _t('Personnel form from the app', 'Personalfragebogen aus der App'),
          openCount: newCount,
          urgent: false,
          onTap: () => setState(() => _area = 'new_employee'),
        ),
        const SizedBox(height: 12),
        _tileCard(
          icon: Icons.schedule_rounded,
          iconBg: const Color(0xFFF5F3FF),
          iconColor: const Color(0xFF7C3AED),
          title: _t('Timesheets', 'Stundenzettel'),
          subtitle: _t('Hours of the month', 'Stunden des Monats'),
          openCount: tsCount,
          urgent: tsUrgent,
          onTap: () => setState(() => _area = 'timesheets'),
        ),
        const SizedBox(height: 12),
        _tileCard(
          icon: Icons.groups_rounded,
          iconBg: AppColors.emeraldBox,
          iconColor: AppColors.emeraldIcon,
          title: _t('Existing employees', 'Bestehende Mitarbeiter'),
          subtitle: '$activeCount ${_t('Active', 'Aktiv')}',
          openCount: exCount,
          urgent: false,
          onTap: () => setState(() => _area = 'existing_employees'),
        ),
      ],
    );
  }

  Widget _tileCard({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String title,
    required String subtitle,
    required int openCount,
    required bool urgent,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.border),
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: iconBg, borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 3),
                  Text(subtitle, style: const TextStyle(color: AppColors.textSecondary, fontSize: 12)),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: openCount == 0
                    ? const Color(0xFFDCFCE7)
                    : (urgent ? const Color(0xFFFEE2E2) : const Color(0xFFFEF3C7)),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                openCount == 0
                    ? '✓ ${_t('Done', 'Fertig')}'
                    : '$openCount ${_t('open', 'offen')}${urgent ? ' · urgent' : ''}',
                style: TextStyle(
                  color: openCount == 0
                      ? const Color(0xFF15803D)
                      : (urgent ? const Color(0xFFB91C1C) : const Color(0xFFB45309)),
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary),
          ],
        ),
      ),
    );
  }

  Widget _buildAreaItemsList(String areaType) {
    final items = _listOfMaps(_record!['items']).where((i) => i['type'] == areaType).toList();
    if (items.isEmpty) {
      return Center(
        child: Text(
          _t('Nothing open in this area.', 'Keine offenen Einträge.'),
          style: const TextStyle(color: AppColors.textSecondary),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: items.length,
      itemBuilder: (_, idx) => _buildItemCard(items[idx]),
    );
  }

  Widget _buildEmployeesList() {
    final emps = _listOfMaps(_record!['employees']);
    final allItems = _listOfMaps(_record!['items']);
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: emps.length,
      itemBuilder: (_, idx) {
        final emp = emps[idx];
        final openForEmp = allItems.where((i) => i['emp_id'] == emp['id'] && i['status'] != 'done').toList();
        return Container(
          margin: const EdgeInsets.only(bottom: 10),
          child: InkWell(
            onTap: () => setState(() => _selectedEmpId = emp['id']?.toString()),
            borderRadius: BorderRadius.circular(14),
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${emp['name']} (${emp['pers_no'] ?? '–'})',
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${emp['job']} · ${emp['employment']} · ${emp['since']}',
                          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      _empStatusChip((emp['status'] ?? 'Active').toString()),
                      if (openForEmp.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEE2E2),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            '${openForEmp.length} ${_t('open', 'offen')}',
                            style: const TextStyle(color: Color(0xFFB91C1C), fontSize: 11, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(width: 4),
                  const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildEmployeeDetail(String empId) {
    final emps = _listOfMaps(_record!['employees']);
    final emp = emps.firstWhere((e) => e['id']?.toString() == empId, orElse: () => emps.first);
    final empItems = _listOfMaps(_record!['items']).where((i) => i['emp_id']?.toString() == empId).toList();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    (emp['name'] ?? '').toString(),
                    style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                  ),
                  _empStatusChip((emp['status'] ?? 'Active').toString()),
                ],
              ),
              const SizedBox(height: 10),
              _kvRow(_t('Pers. no.', 'Personalnr.'), (emp['pers_no'] ?? '–').toString()),
              _kvRow(_t('Job', 'Tätigkeit'), (emp['job'] ?? '–').toString()),
              _kvRow(_t('Employment', 'Beschäftigung'), (emp['employment'] ?? '–').toString()),
              _kvRow(_t('Since', 'Seit'), (emp['since'] ?? '–').toString()),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Text(
          _t('All items of this employee', 'Alle Vorgänge dieses Mitarbeiters'),
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 10),
        if (empItems.isEmpty)
          Text(
            _t('No items for this employee.', 'Keine Vorgänge vorhanden.'),
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
          )
        else
          ...empItems.map(_buildItemCard),
      ],
    );
  }

  Widget _buildItemCard(Map<String, dynamic> item) {
    final bool urgent = item['urgent'] == true;
    final bool isDone = item['status'] == 'done';
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        onTap: () {
          _syncControllersForItem(item);
          setState(() => _selectedItemId = item['id']?.toString());
        },
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      (item['title'] ?? '').toString(),
                      style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w700, fontSize: 14),
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: isDone
                          ? const Color(0xFFDCFCE7)
                          : (urgent ? const Color(0xFFFEE2E2) : const Color(0xFFF1F5F9)),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      isDone ? 'Done' : (item['deadline_label'] ?? '').toString(),
                      style: TextStyle(
                        color: isDone
                            ? const Color(0xFF15803D)
                            : (urgent ? const Color(0xFFB91C1C) : AppColors.textSecondary),
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Received ${item['received_at']} · ${item['assignee']}',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildItemDetail(Map<String, dynamic> item) {
    final id = item['id']?.toString() ?? '';
    final type = (item['type'] ?? '').toString();
    final cl = item['checklist'] is Map ? Map<String, dynamic>.from(item['checklist'] as Map) : <String, dynamic>{};
    final submitted = _listOfMaps(item['submitted_data']);
    final calc = _listOfMaps(item['calculated_by_app']);
    final bool isDone = item['status'] == 'done';

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text((item['title'] ?? '').toString(), style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text(
          'Received ${item['received_at']} · Deadline ${item['deadline_at']} · ${item['assignee']}',
          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
        ),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(_t('Submitted data', 'Eingereichte Daten'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
              const SizedBox(height: 8),
              ...submitted.map((r) => _kvRow((r['label'] ?? '').toString(), (r['value'] ?? '').toString())),
            ],
          ),
        ),
        if (calc.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(_t('Calculated by the app', 'Von der App berechnet'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                const SizedBox(height: 8),
                ...calc.map((r) => _kvRow((r['label'] ?? '').toString(), (r['value'] ?? '').toString())),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        if (type == 'immediate_notification')
          CheckboxListTile(
            value: cl['sent_via_agenda'] == true,
            onChanged: isDone ? null : (v) => _runAction(id, 'start_working', checklist: {'sent_via_agenda': v == true}),
            title: Text(_t('Immediate notification sent via Agenda', 'Sofortmeldung über Agenda gesendet'), style: const TextStyle(fontSize: 13)),
          ),
        if (type == 'new_employee') ...[
          TextField(
            controller: _activityCtrl,
            decoration: InputDecoration(
              labelText: _t('Activity code digits 1–5 (Agenda list) *', 'Tätigkeitsschlüssel Ziffer 1–5 *'),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _persNoCtrl,
            decoration: InputDecoration(
              labelText: _t('Personnel no. in Agenda *', 'Personalnr. in Agenda *'),
              border: const OutlineInputBorder(),
            ),
          ),
          CheckboxListTile(
            value: cl['setup_registered'] == true,
            onChanged: isDone
                ? null
                : (v) => _runAction(id, 'start_working', checklist: {
                      'activity_code_1_5': _activityCtrl.text,
                      'personnel_no': _persNoCtrl.text,
                      'setup_registered': v == true,
                    }),
            title: Text(_t('Set up in Agenda and registered', 'In Agenda angelegt & angemeldet'), style: const TextStyle(fontSize: 13)),
          ),
        ],
        if (type == 'timesheets')
          CheckboxListTile(
            value: cl['hours_entered'] == true,
            onChanged: isDone ? null : (v) => _runAction(id, 'start_working', checklist: {'hours_entered': v == true}),
            title: Text(_t('Hours entered in Agenda', 'Stunden in Agenda erfasst'), style: const TextStyle(fontSize: 13)),
          ),
        if (type == 'sick_note')
          CheckboxListTile(
            value: cl['eau_retrieved'] == true,
            onChanged: isDone ? null : (v) => _runAction(id, 'start_working', checklist: {'eau_retrieved': v == true}),
            title: Text(_t('eAU retrieved and entered in Agenda', 'eAU abgerufen & in Agenda erfasst'), style: const TextStyle(fontSize: 13)),
          ),
        const SizedBox(height: 10),
        if (!isDone)
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _busy ? null : () => _runAction(id, 'start_working'),
                  child: Text(_t('Start working', 'Bearbeiten')),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ElevatedButton(
                  onPressed: _busy
                      ? null
                      : () => _runAction(
                            id,
                            'done',
                            checklist: type == 'new_employee'
                                ? {
                                    'activity_code_1_5': _activityCtrl.text,
                                    'personnel_no': _persNoCtrl.text,
                                  }
                                : null,
                          ),
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF16A34A), foregroundColor: Colors.white),
                  child: Text(_t('Done', 'Erledigt')),
                ),
              ),
            ],
          ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: const Color(0xFFF5F3FF),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFFDDD6FE)),
          ),
          child: Text(
            '${_t('Client sees in app', 'Mandant sieht in App')}: ${item['app_status_text'] ?? ''}',
            style: const TextStyle(color: Color(0xFF5B21B6), fontSize: 12, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }

  Widget _empStatusChip(String status) {
    Color bg = const Color(0xFFDCFCE7);
    Color fg = const Color(0xFF15803D);
    if (status == 'In review') {
      bg = const Color(0xFFFEF3C7);
      fg = const Color(0xFFB45309);
    } else if (status == 'Data missing') {
      bg = const Color(0xFFFEE2E2);
      fg = const Color(0xFFB91C1C);
    } else if (status == 'Left') {
      bg = const Color(0xFFF1F5F9);
      fg = const Color(0xFF475569);
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
      child: Text(status, style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w700)),
    );
  }

  Widget _kvRow(String k, String v) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(k, style: const TextStyle(color: AppColors.textSecondary, fontSize: 12)),
          Text(v, style: const TextStyle(color: AppColors.textPrimary, fontSize: 12, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}
