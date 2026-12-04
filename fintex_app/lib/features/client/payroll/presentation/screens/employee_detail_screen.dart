import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

class EmployeeDetailScreen extends StatefulWidget {
  final UserModel user;
  final PayrollEmployee employee;

  const EmployeeDetailScreen({
    super.key,
    required this.user,
    required this.employee,
  });

  @override
  State<EmployeeDetailScreen> createState() => _EmployeeDetailScreenState();
}

class _EmployeeDetailScreenState extends State<EmployeeDetailScreen> {
  late PayrollEmployee _emp;
  bool _loading = false;
  bool _saving = false;

  bool _employmentOpen = true;
  bool _personalOpen = true;
  bool _socialOpen = false;
  bool _taxOpen = false;
  bool _childrenOpen = false;
  bool _statusOpen = false;
  bool _educationOpen = false;
  bool _bankOpen = false;

  @override
  void initState() {
    super.initState();
    _emp = widget.employee;
    _refreshFromDb();
  }

  Future<void> _refreshFromDb() async {
    if (_emp.id.isEmpty) return;
    setState(() => _loading = true);
    final fresh = await ApiService.fetchPayrollEmployeeById(_emp.id);
    if (!mounted) return;
    setState(() {
      if (fresh != null) _emp = fresh;
      _loading = false;
    });
  }

  String _val(String? raw) =>
      (raw != null && raw.trim().isNotEmpty) ? raw.trim() : '—';

  Future<void> _openEditFieldsSheet({
    required String sectionTitle,
    required List<({String key, String label, String initial})> fields,
  }) async {
    final isDe = Tr.currentLang == 'de';
    final controllers = {
      for (final f in fields) f.key: TextEditingController(text: f.initial),
    };

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(
          left: 20,
          right: 20,
          top: 24,
          bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      '${isDe ? 'Bearbeiten: ' : 'Edit: '}$sectionTitle',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => Navigator.pop(ctx),
                    child: Container(
                      padding: const EdgeInsets.all(6),
                      decoration: const BoxDecoration(
                        color: AppColors.background,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.close_rounded,
                        color: AppColors.textSecondary,
                        size: 20,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              for (final f in fields) ...[
                TextField(
                  controller: controllers[f.key],
                  decoration: InputDecoration(
                    labelText: f.label,
                    filled: true,
                    fillColor: AppColors.background,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: const BorderSide(color: AppColors.primary),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              const SizedBox(height: 8),
              SizedBox(
                height: 52,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                  ),
                  onPressed: () async {
                    final updates = <String, dynamic>{
                      for (final f in fields)
                        f.key: controllers[f.key]!.text.trim(),
                    };
                    Navigator.pop(ctx);
                    setState(() => _saving = true);
                    final res = await ApiService.updatePayrollEmployee(
                      _emp.id,
                      updates,
                    );
                    if (!mounted) return;
                    setState(() {
                      _saving = false;
                      if (res['employee'] is PayrollEmployee) {
                        _emp = res['employee'] as PayrollEmployee;
                      }
                    });
                    if (res['success'] == true) {
                      AppSnackbar.success(
                        context,
                        isDe ? 'Änderungen gespeichert' : 'Changes saved',
                      );
                    } else {
                      AppSnackbar.error(
                        context,
                        res['error']?.toString() ?? 'Update failed',
                      );
                    }
                  },
                  child: Text(
                    isDe ? 'Speichern' : 'Save',
                    style: const TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    for (final c in controllers.values) {
      c.dispose();
    }
  }

  Future<void> _reportSickDialog(bool isDe) async {
    final now = DateTime.now();
    final today =
        '${now.day.toString().padLeft(2, '0')}/${now.month.toString().padLeft(2, '0')}/${now.year}';
    final fromCtrl = TextEditingController(text: today);
    final toCtrl = TextEditingController(text: today);

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(
          isDe ? 'Krankmeldung erfassen' : 'Report sick note',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: fromCtrl,
              decoration: InputDecoration(labelText: isDe ? 'Von' : 'From'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: toCtrl,
              decoration: InputDecoration(labelText: isDe ? 'Bis' : 'To'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(Tr.get('cancel')),
          ),
          ElevatedButton(
            onPressed: () async {
              final details =
                  'Sick note: ${fromCtrl.text.trim()} to ${toCtrl.text.trim()}';
              Navigator.pop(ctx);
              setState(() => _saving = true);
              final res = await ApiService.addPayrollEmployeeEvent(
                _emp.id,
                type: 'SICK_NOTE',
                date: fromCtrl.text.trim(),
                details: details,
              );
              if (!mounted) return;
              setState(() {
                _saving = false;
                if (res['employee'] is PayrollEmployee) {
                  _emp = res['employee'] as PayrollEmployee;
                }
              });
              if (res['success'] == true) {
                AppSnackbar.success(
                  context,
                  isDe ? 'Krankmeldung gemeldet' : 'Sick note reported',
                );
              } else {
                AppSnackbar.error(
                  context,
                  res['error']?.toString() ?? 'Failed',
                );
              }
            },
            child: Text(Tr.get('save')),
          ),
        ],
      ),
    );
    fromCtrl.dispose();
    toCtrl.dispose();
  }

  Future<void> _changePayHoursDialog(bool isDe) async {
    final wageCtrl = TextEditingController(text: _emp.wageAmount ?? '');
    final hoursCtrl = TextEditingController(text: _emp.hoursPerWeek ?? '');

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(
          isDe ? 'Gehalt / Stunden ändern' : 'Change pay / hours',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: wageCtrl,
              decoration: InputDecoration(
                labelText: isDe ? 'Lohn / Gehalt (€)' : 'Wage / Salary (€)',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: hoursCtrl,
              decoration: InputDecoration(
                labelText: isDe ? 'Stunden pro Woche' : 'Hours per week',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(Tr.get('cancel')),
          ),
          ElevatedButton(
            onPressed: () async {
              Navigator.pop(ctx);
              setState(() => _saving = true);
              final res = await ApiService.addPayrollEmployeeEvent(
                _emp.id,
                type: 'PAY_CHANGE',
                wageAmount: wageCtrl.text.trim(),
                hoursPerWeek: hoursCtrl.text.trim(),
              );
              if (!mounted) return;
              setState(() {
                _saving = false;
                if (res['employee'] is PayrollEmployee) {
                  _emp = res['employee'] as PayrollEmployee;
                }
              });
              if (res['success'] == true) {
                AppSnackbar.success(
                  context,
                  isDe ? 'Gehalt / Stunden geändert' : 'Pay / hours updated',
                );
              } else {
                AppSnackbar.error(
                  context,
                  res['error']?.toString() ?? 'Failed',
                );
              }
            },
            child: Text(Tr.get('save')),
          ),
        ],
      ),
    );
    wageCtrl.dispose();
    hoursCtrl.dispose();
  }

  Future<void> _reportLeavingDialog(bool isDe) async {
    final now = DateTime.now();
    final defaultDate =
        '${now.day.toString().padLeft(2, '0')}/${now.month.toString().padLeft(2, '0')}/${now.year}';
    final dateCtrl = TextEditingController(text: defaultDate);

    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(
          isDe ? 'Austritt melden' : 'Report leaving',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        content: TextField(
          controller: dateCtrl,
          decoration: InputDecoration(
            labelText: isDe ? 'Austrittsdatum' : 'Leaving date',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(Tr.get('cancel')),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () async {
              Navigator.pop(ctx);
              setState(() => _saving = true);
              final res = await ApiService.addPayrollEmployeeEvent(
                _emp.id,
                type: 'LEAVING',
                leavingDate: dateCtrl.text.trim(),
              );
              if (!mounted) return;
              setState(() {
                _saving = false;
                if (res['employee'] is PayrollEmployee) {
                  _emp = res['employee'] as PayrollEmployee;
                }
              });
              if (res['success'] == true) {
                AppSnackbar.success(
                  context,
                  isDe ? 'Austritt gemeldet' : 'Leaving reported',
                );
              } else {
                AppSnackbar.error(
                  context,
                  res['error']?.toString() ?? 'Failed',
                );
              }
            },
            child: Text(Tr.get('save')),
          ),
        ],
      ),
    );
    dateCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final yesStr = isDe ? 'ja' : 'yes';
        final noStr = isDe ? 'nein' : 'no';

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Header
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context, _emp),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          _emp.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      if (_loading || _saving)
                        const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.primary,
                          ),
                        ),
                    ],
                  ),
                ),
                Expanded(
                  child: RefreshIndicator(
                    color: AppColors.primary,
                    onRefresh: _refreshFromDb,
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(
                        parent: BouncingScrollPhysics(),
                      ),
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
                      children: [
                        // Profile info card with gradient accent
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(
                              colors: [Color(0xFF0F2C24), Color(0xFF1E293B)],
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                            ),
                            borderRadius: BorderRadius.circular(24),
                            border: Border.all(
                              color: const Color(0xFF10B981)
                                  .withValues(alpha: 0.3),
                            ),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x14000000),
                                blurRadius: 16,
                                offset: Offset(0, 6),
                              ),
                            ],
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 60,
                                height: 60,
                                decoration: BoxDecoration(
                                  color: _emp.isActive
                                      ? const Color(0xFF10B981)
                                      : const Color(0xFF64748B),
                                  borderRadius: BorderRadius.circular(18),
                                  boxShadow: const [
                                    BoxShadow(
                                      color: Color(0x3310B981),
                                      blurRadius: 8,
                                      offset: Offset(0, 3),
                                    ),
                                  ],
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  _emp.initials,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 20,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      _emp.name,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 19,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 6,
                                      crossAxisAlignment:
                                          WrapCrossAlignment.center,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 10,
                                            vertical: 4,
                                          ),
                                          decoration: BoxDecoration(
                                            color: (_emp.isActive
                                                    ? const Color(0xFF10B981)
                                                    : const Color(0xFFEF4444))
                                                .withValues(alpha: 0.2),
                                            borderRadius:
                                                BorderRadius.circular(8),
                                            border: Border.all(
                                              color: (_emp.isActive
                                                      ? const Color(0xFF10B981)
                                                      : const Color(0xFFEF4444))
                                                  .withValues(alpha: 0.4),
                                            ),
                                          ),
                                          child: Text(
                                            _emp.isActive
                                                ? (isDe
                                                    ? '● Aktiv'
                                                    : '● Active')
                                                : (isDe
                                                    ? '● Ausgeschieden'
                                                    : '● Left'),
                                            style: TextStyle(
                                              color: _emp.isActive
                                                  ? const Color(0xFF6EE7B7)
                                                  : const Color(0xFFFCA5A5),
                                              fontSize: 11.5,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                        ),
                                        Text(
                                          _emp.subtitleSummary,
                                          style: const TextStyle(
                                            color: Colors.white70,
                                            fontSize: 12.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 18),
                        // Action buttons row (3 cards)
                        Row(
                          children: [
                            Expanded(
                              child: _actionCard(
                                icon: Icons.add_circle_outline_rounded,
                                iconColor: const Color(0xFF10B981),
                                label:
                                    isDe ? 'Krank melden' : 'Report sick',
                                onTap: () => _reportSickDialog(isDe),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _actionCard(
                                icon: Icons.euro_rounded,
                                iconColor: const Color(0xFF0284C7),
                                label: isDe
                                    ? 'Gehalt / Stunden'
                                    : 'Change pay / hours',
                                onTap: () => _changePayHoursDialog(isDe),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _actionCard(
                                icon: Icons.exit_to_app_rounded,
                                iconColor: const Color(0xFFEF4444),
                                label: isDe
                                    ? 'Austritt melden'
                                    : 'Report leaving',
                                onTap: () => _reportLeavingDialog(isDe),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 22),
                        // Section: Employment
                        _sectionCard(
                          title: isDe ? 'Beschäftigung' : 'Employment',
                          isOpen: _employmentOpen,
                          onToggle: () => setState(
                            () => _employmentOpen = !_employmentOpen,
                          ),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle:
                                isDe ? 'Beschäftigung' : 'Employment',
                            fields: [
                              (
                                key: 'job_title',
                                label: isDe ? 'Tätigkeit' : 'Job title',
                                initial: _emp.position,
                              ),
                              (
                                key: 'employment_type',
                                label: isDe ? 'Art' : 'Type',
                                initial: _emp.employmentType ?? '',
                              ),
                              (
                                key: 'hours_per_week',
                                label: 'h/week',
                                initial: _emp.hoursPerWeek ?? '',
                              ),
                              (
                                key: 'vacation_days',
                                label: isDe ? 'Urlaubstage' : 'Vacation days',
                                initial: _emp.vacationDays ?? '',
                              ),
                              (
                                key: 'wage_amount',
                                label: isDe ? 'Gehalt in €' : 'Pay in €',
                                initial: _emp.wageAmount ?? '',
                              ),
                              (
                                key: 'start_date',
                                label: isDe ? 'Beginn' : 'Start date',
                                initial: _emp.startDate,
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe
                                  ? 'Was macht der Mitarbeiter?'
                                  : 'What does the employee do?',
                              _val(_emp.position),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Art' : 'Type',
                              _val(_emp.employmentType),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('h/week', _val(_emp.hoursPerWeek)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Urlaubstage' : 'Vacation days',
                              _val(_emp.vacationDays),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Gehaltsart' : 'Pay type',
                              _val(_emp.payType),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Gehalt in €' : 'Pay in €',
                              (_emp.wageAmount ?? '').isNotEmpty
                                  ? '${_emp.wageAmount} €'
                                  : '—',
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Monatlich ca.' : 'Monthly approx.',
                              _emp.monthlyApproxLabel,
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'seit' : 'since',
                              _val(_emp.startDate),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 1: Personal details
                        _sectionCard(
                          title: isDe
                              ? 'Persönliche Angaben'
                              : 'Personal details',
                          isOpen: _personalOpen,
                          onToggle: () =>
                              setState(() => _personalOpen = !_personalOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe
                                ? 'Persönliche Angaben'
                                : 'Personal details',
                            fields: [
                              (
                                key: 'first_name',
                                label: isDe ? 'Vorname' : 'First name',
                                initial: _emp.firstName,
                              ),
                              (
                                key: 'last_name',
                                label: isDe ? 'Nachname' : 'Last name',
                                initial: _emp.lastName,
                              ),
                              (
                                key: 'birth_date',
                                label: isDe ? 'Geburtsdatum' : 'Date of birth',
                                initial: _emp.birthDate ?? '',
                              ),
                              (
                                key: 'street',
                                label: isDe ? 'Straße' : 'Street',
                                initial: _emp.street ?? '',
                              ),
                              (
                                key: 'house_number',
                                label: isDe ? 'Hausnummer' : 'Number',
                                initial: _emp.houseNumber ?? '',
                              ),
                              (
                                key: 'postal_code',
                                label: 'Postcode',
                                initial: _emp.postalCode ?? '',
                              ),
                              (
                                key: 'city',
                                label: 'City',
                                initial: _emp.city ?? '',
                              ),
                              (
                                key: 'phone',
                                label: 'Phone',
                                initial: _emp.phone ?? '',
                              ),
                              (
                                key: 'email',
                                label: 'Email',
                                initial: _emp.email ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe ? 'Vorname' : 'First name',
                              _val(_emp.firstName),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Nachname' : 'Last name',
                              _val(_emp.lastName),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Geburtsname' : 'Birth name',
                              _val(_emp.birthName),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Geburtsdatum' : 'Date of birth',
                              _val(_emp.birthDate),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Geburtsort' : 'Place of birth',
                              _val(_emp.birthPlace),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Geschlecht' : 'Gender',
                              _val(_emp.gender),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Staatsangehörigkeit' : 'Nationality',
                              _val(_emp.nationality),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Straße und Hausnummer'
                                  : 'Street and number',
                              _emp.fullAddressLine,
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('Postcode', _val(_emp.postalCode)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('City', _val(_emp.city)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('Phone', _val(_emp.phone)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('Email', _val(_emp.email)),
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 2: Social security
                        _sectionCard(
                          title: isDe
                              ? 'Sozialversicherung'
                              : 'Social security',
                          isOpen: _socialOpen,
                          onToggle: () =>
                              setState(() => _socialOpen = !_socialOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe
                                ? 'Sozialversicherung'
                                : 'Social security',
                            fields: [
                              (
                                key: 'sv_number',
                                label: isDe
                                    ? 'Sozialversicherungsnummer'
                                    : 'Social security number',
                                initial: _emp.svNumber ?? '',
                              ),
                              (
                                key: 'health_fund',
                                label: isDe
                                    ? 'Krankenkasse'
                                    : 'Health insurance fund',
                                initial: _emp.healthFund ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe
                                  ? 'Hat der Mitarbeiter eine SV-Nummer?'
                                  : 'Does the employee have a social security number?',
                              _emp.hasSvNumber ? yesStr : noStr,
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Sozialversicherungsnummer'
                                  : 'Social security number',
                              _val(_emp.svNumber),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Krankenkasse' : 'Health insurance',
                              _emp.isStatutoryHealth
                                  ? (isDe ? 'gesetzlich' : 'statutory')
                                  : (isDe ? 'privat' : 'private'),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Krankenkasse Name'
                                  : 'Health insurance fund',
                              _val(_emp.healthFund),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 3: Tax
                        _sectionCard(
                          title: isDe ? 'Steuer' : 'Tax',
                          isOpen: _taxOpen,
                          onToggle: () =>
                              setState(() => _taxOpen = !_taxOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe ? 'Steuer' : 'Tax',
                            fields: [
                              (
                                key: 'tax_id',
                                label: 'Tax ID',
                                initial: _emp.taxId ?? '',
                              ),
                              (
                                key: 'denomination',
                                label: isDe ? 'Religion' : 'Religion',
                                initial: _emp.denomination ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow('Tax ID', _val(_emp.taxId)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Religion (für Kirchensteuer)'
                                  : 'Religion (for church tax)',
                              _val(_emp.denomination),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 4: Children
                        _sectionCard(
                          title: isDe ? 'Kinder' : 'Children',
                          isOpen: _childrenOpen,
                          onToggle: () =>
                              setState(() => _childrenOpen = !_childrenOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe ? 'Kinder' : 'Children',
                            fields: [
                              (
                                key: 'child_name',
                                label: isDe ? 'Vorname Kind' : 'Child name',
                                initial: _emp.childName ?? '',
                              ),
                              (
                                key: 'child_birth_date',
                                label:
                                    isDe ? 'Geburtsdatum Kind' : 'Child DOB',
                                initial: _emp.childBirthDate ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe
                                  ? 'Hat der Mitarbeiter Kinder?'
                                  : 'Does the employee have children?',
                              _emp.hasChildren ? yesStr : noStr,
                            ),
                            if (_emp.hasChildren) ...[
                              const Divider(
                                height: 20,
                                color: AppColors.border,
                              ),
                              _detailRow(
                                isDe ? 'Vorname des Kindes' : 'Child first name',
                                _val(_emp.childName),
                              ),
                              const Divider(
                                height: 20,
                                color: AppColors.border,
                              ),
                              _detailRow(
                                isDe
                                    ? 'Geburtsdatum des Kindes'
                                    : 'Child date of birth',
                                _val(_emp.childBirthDate),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 5: Status and other jobs
                        _sectionCard(
                          title: isDe
                              ? 'Status und andere Jobs'
                              : 'Status and other jobs',
                          isOpen: _statusOpen,
                          onToggle: () =>
                              setState(() => _statusOpen = !_statusOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe
                                ? 'Status und andere Jobs'
                                : 'Status and other jobs',
                            fields: [
                              (
                                key: 'current_status',
                                label: isDe ? 'Status' : 'Current status',
                                initial: _emp.currentStatus ?? '',
                              ),
                              (
                                key: 'other_job',
                                label: isDe ? 'Weitere Jobs' : 'Other jobs',
                                initial: _emp.otherJob ?? '',
                              ),
                              (
                                key: 'other_employer',
                                label: isDe
                                    ? 'Anderer Arbeitgeber'
                                    : 'Other employer',
                                initial: _emp.otherEmployer ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe
                                  ? 'Was ist der Mitarbeiter derzeit?'
                                  : 'What is the employee currently?',
                              _val(_emp.currentStatus),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Hat der Mitarbeiter andere Jobs?'
                                  : 'Does the employee have other jobs?',
                              _val(_emp.otherJob),
                            ),
                            if ((_emp.otherEmployer ?? '').isNotEmpty) ...[
                              const Divider(
                                height: 20,
                                color: AppColors.border,
                              ),
                              _detailRow(
                                isDe ? 'Arbeitgeber' : 'Employer',
                                _val(_emp.otherEmployer),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 6: Education
                        _sectionCard(
                          title: isDe ? 'Ausbildung' : 'Education',
                          isOpen: _educationOpen,
                          onToggle: () => setState(
                            () => _educationOpen = !_educationOpen,
                          ),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle: isDe ? 'Ausbildung' : 'Education',
                            fields: [
                              (
                                key: 'school_education',
                                label: isDe
                                    ? 'Schulabschluss'
                                    : 'School qualification',
                                initial: _emp.schoolEducation ?? '',
                              ),
                              (
                                key: 'vocational_education',
                                label: isDe
                                    ? 'Berufsabschluss'
                                    : 'Vocational qualification',
                                initial: _emp.vocationalEducation ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe
                                  ? 'Höchster Schulabschluss'
                                  : 'Highest school qualification',
                              _val(_emp.schoolEducation),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow(
                              isDe
                                  ? 'Höchster Berufsabschluss'
                                  : 'Highest vocational qualification',
                              _val(_emp.vocationalEducation),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        // Section 7: Bank details
                        _sectionCard(
                          title: isDe ? 'Bankverbindung' : 'Bank details',
                          isOpen: _bankOpen,
                          onToggle: () =>
                              setState(() => _bankOpen = !_bankOpen),
                          onEdit: () => _openEditFieldsSheet(
                            sectionTitle:
                                isDe ? 'Bankverbindung' : 'Bank details',
                            fields: [
                              (
                                key: 'account_holder',
                                label: isDe ? 'Kontoinhaber' : 'Account holder',
                                initial: _emp.accountHolder ?? _emp.name,
                              ),
                              (
                                key: 'iban',
                                label: 'IBAN',
                                initial: _emp.iban ?? '',
                              ),
                              (
                                key: 'bic',
                                label: 'BIC',
                                initial: _emp.bic ?? '',
                              ),
                            ],
                          ),
                          children: [
                            _detailRow(
                              isDe ? 'Kontoinhaber' : 'Account holder',
                              _val(_emp.accountHolder ?? _emp.name),
                            ),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('IBAN', _val(_emp.iban)),
                            const Divider(height: 20, color: AppColors.border),
                            _detailRow('BIC', _val(_emp.bic)),
                          ],
                        ),
                        const SizedBox(height: 24),
                        Text(
                          isDe ? 'Historie' : 'History',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: _emp.history.isEmpty
                              ? _detailRow(
                                  _val(_emp.startDate),
                                  isDe
                                      ? 'Mitarbeiter angelegt'
                                      : 'Employee registered',
                                )
                              : Column(
                                  children: [
                                    for (var i = 0;
                                        i < _emp.history.length;
                                        i++) ...[
                                      _detailRow(
                                        _emp.history[i].date,
                                        _emp.history[i].event,
                                      ),
                                      if (i < _emp.history.length - 1)
                                        const Divider(
                                          height: 20,
                                          color: AppColors.border,
                                        ),
                                    ],
                                  ],
                                ),
                        ),
                        const SizedBox(height: 20),
                        Text(
                          isDe
                              ? 'Mitarbeiter können nicht gelöscht werden. Wenn das Arbeitsverhältnis endet, melden Sie bitte das Austrittsdatum.'
                              : 'Employees cannot be deleted. When employment ends, please report the leaving date.',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 12,
                            height: 1.35,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _actionCard({
    required IconData icon,
    required Color iconColor,
    required String label,
    required VoidCallback onTap,
  }) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(18),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: iconColor.withValues(alpha: 0.15),
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, color: iconColor, size: 20),
              ),
              const SizedBox(height: 8),
              Text(
                label,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  height: 1.2,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _sectionCard({
    required String title,
    required bool isOpen,
    required VoidCallback onToggle,
    required VoidCallback onEdit,
    required List<Widget> children,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          InkWell(
            onTap: onToggle,
            borderRadius: BorderRadius.circular(20),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Icon(
                    isOpen
                        ? Icons.keyboard_arrow_down_rounded
                        : Icons.chevron_right_rounded,
                    color: AppColors.textPrimary,
                    size: 22,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      title,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: onEdit,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.15),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        Tr.currentLang == 'de' ? 'Bearbeiten' : 'Edit',
                        style: const TextStyle(
                          color: Color(0xFF10B981),
                          fontSize: 11.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (isOpen) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: children,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _detailRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Expanded(
          child: Text(
            label,
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 13.5,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }
}
