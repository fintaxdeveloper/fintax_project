import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/empty_state.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/widgets/action_needed_card.dart';
import 'new_employee_choice_screen.dart';
import 'new_employee_screen.dart';
import 'timesheets_screen.dart';
import 'employee_detail_screen.dart';
import '../widgets/payroll_query_card.dart';

class PayrollScreen extends StatefulWidget {
  final UserModel user;
  const PayrollScreen({super.key, required this.user});

  @override
  State<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends State<PayrollScreen> {
  int _teamTab = 0; // 0: Active, 1: Left
  List<PayrollEmployee> _employees = [];
  List<Map<String, dynamic>> _actionNeeded = [];
  List<Map<String, dynamic>> _queries = [];
  bool _sofortmeldungRequired = true;
  String _companyNumber = '';
  bool _actionDropdownOpen = false;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadOverview();
  }

  Future<void> _loadOverview() async {
    setState(() => _loading = true);
    final res = await ApiService.fetchPayrollOverview(
      clientId: widget.user.id,
    );
    if (!mounted) return;
    setState(() {
      _employees = (res['employees'] as List<PayrollEmployee>?) ?? [];
      _actionNeeded =
          (res['actionNeeded'] as List<Map<String, dynamic>>?) ?? [];
      _queries = (res['queries'] as List<Map<String, dynamic>>?) ?? [];
      _sofortmeldungRequired = res['sofortmeldungRequired'] != false;
      _companyNumber = (res['companyNumber'] ?? '').toString();
      _loading = false;
    });
  }

  Future<void> _openNewEmployeeChoice() async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => NewEmployeeChoiceScreen(
          user: widget.user,
          sofortmeldungRequired: _sofortmeldungRequired,
          companyNumber: _companyNumber,
        ),
      ),
    );
    _loadOverview();
  }

  Future<void> _openTimesheets() async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => TimesheetsScreen(
          user: widget.user,
          initialEmployees: _employees.where((e) => e.isActive).toList(),
        ),
      ),
    );
    _loadOverview();
  }

  Future<void> _openEmployee(PayrollEmployee emp) async {
    if (emp.isDraft || emp.isDataMissing) {
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => NewEmployeeScreen(
            user: widget.user,
            initialEmployee: emp,
            initialStep: emp.resumeStep,
          ),
        ),
      );
    } else {
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => EmployeeDetailScreen(
            user: widget.user,
            employee: emp,
          ),
        ),
      );
    }
    _loadOverview();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDeLang = lang == 'de';
        final activeEmployees = _employees.where((e) => e.isActive).toList();
        final leftEmployees = _employees.where((e) => !e.isActive).toList();
        final visibleEmployees = _teamTab == 0 ? activeEmployees : leftEmployees;
        final companyLabel = (widget.user.companyName ?? '').isNotEmpty
            ? widget.user.companyName!
            : widget.user.displayName;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: RefreshIndicator(
              color: AppColors.primary,
              onRefresh: _loadOverview,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(
                  parent: BouncingScrollPhysics(),
                ),
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                children: [
                  // Header
                  Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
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
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDeLang ? 'Lohnbuchhaltung' : 'Payroll',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 24,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.5,
                              ),
                            ),
                            Text(
                              companyLabel,
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // Questions from FinTax (Ask client) – answer right here
                  if (_queries.isNotEmpty) ...[
                    Text(
                      isDeLang
                          ? '💬 Rückfrage von FinTax (${_queries.length})'
                          : '💬 Query from FinTax (${_queries.length})',
                      style: const TextStyle(
                        color: Color(0xFFB91C1C),
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 10),
                    for (final q in _queries)
                      PayrollQueryCard(
                        key: ValueKey('pq_${q['id']}'),
                        query: q,
                        isDe: isDeLang,
                        clientId: widget.user.id,
                        onAnswered: _loadOverview,
                      ),
                    const SizedBox(height: 4),
                  ],

                  // Action Needed Banner (collapsed by default)
                  if (_actionNeeded.isNotEmpty) ...[
                    ActionNeededCardWidget(
                      count: _actionNeeded.length,
                      isDe: isDeLang,
                      onTap: () => setState(
                        () => _actionDropdownOpen = !_actionDropdownOpen,
                      ),
                    ),
                    if (_actionDropdownOpen)
                      Container(
                        margin: const EdgeInsets.only(top: 8),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: const Color(0xFFFCA5A5)),
                        ),
                        child: Column(
                          children: [
                            for (final act in _actionNeeded)
                              InkWell(
                                onTap: () {
                                  setState(() => _actionDropdownOpen = false);
                                  if (act['type'] == 'TIMESHEET_DUE') {
                                    _openTimesheets();
                                  } else if (act['type'] == 'QUERY') {
                                    // the question box is shown at the top of this screen
                                  } else if (act['employee_id'] != null) {
                                    final match = _employees.where(
                                      (e) => e.id == act['employee_id'].toString(),
                                    );
                                    if (match.isNotEmpty) {
                                      _openEmployee(match.first);
                                    }
                                  }
                                },
                                borderRadius: BorderRadius.circular(10),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 8,
                                    horizontal: 6,
                                  ),
                                  child: Row(
                                    children: [
                                      const Icon(
                                        Icons.notifications_active_outlined,
                                        color: Color(0xFFB91C1C),
                                        size: 16,
                                      ),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Text(
                                          (act['title'] ?? '').toString(),
                                          style: const TextStyle(
                                            color: AppColors.textPrimary,
                                            fontSize: 13.5,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                      const Icon(
                                        Icons.chevron_right_rounded,
                                        color: AppColors.textSecondary,
                                        size: 18,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 16),
                  ],

                  // Card 1: New employee
                  GestureDetector(
                    onTap: _openNewEmployeeChoice,
                    child: Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(
                          color: AppColors.emeraldIcon,
                          width: 1.5,
                        ),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x0C0A4B4E),
                            blurRadius: 14,
                            offset: Offset(0, 4),
                          ),
                        ],
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 48,
                            height: 48,
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: const Icon(
                              Icons.person_add_rounded,
                              color: AppColors.emeraldIcon,
                              size: 24,
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isDeLang
                                      ? 'Neuer Mitarbeiter'
                                      : 'New employee',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  isDeLang
                                      ? 'Neuen Mitarbeiter registrieren'
                                      : 'Register a new employee',
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(
                            Icons.chevron_right_rounded,
                            color: AppColors.textSecondary,
                            size: 22,
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Card 2: Timesheets
                  GestureDetector(
                    onTap: _openTimesheets,
                    child: Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: AppColors.border),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x0C0A4B4E),
                            blurRadius: 14,
                            offset: Offset(0, 4),
                          ),
                        ],
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 48,
                            height: 48,
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: const Icon(
                              Icons.access_time_rounded,
                              color: AppColors.emeraldIcon,
                              size: 24,
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isDeLang ? 'Stundenzettel' : 'Timesheets',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  isDeLang
                                      ? 'Stunden für diesen Monat senden'
                                      : "Send this month's hours",
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(
                            Icons.chevron_right_rounded,
                            color: AppColors.textSecondary,
                            size: 22,
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),

                  Text(
                    isDeLang ? 'Ihr Team' : 'Your team',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 16.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Team Tabs (Active vs Left)
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: GestureDetector(
                            onTap: () => setState(() => _teamTab = 0),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: _teamTab == 0
                                    ? AppColors.primary
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                isDeLang
                                    ? 'Aktiv (${activeEmployees.length})'
                                    : 'Active (${activeEmployees.length})',
                                style: TextStyle(
                                  color: _teamTab == 0
                                      ? Colors.white
                                      : AppColors.textSecondary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        ),
                        Expanded(
                          child: GestureDetector(
                            onTap: () => setState(() => _teamTab = 1),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: _teamTab == 1
                                    ? AppColors.primary
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                isDeLang
                                    ? 'Ausgeschieden (${leftEmployees.length})'
                                    : 'Left (${leftEmployees.length})',
                                style: TextStyle(
                                  color: _teamTab == 1
                                      ? Colors.white
                                      : AppColors.textSecondary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),

                  if (_loading)
                    const Padding(
                      padding: EdgeInsets.all(40),
                      child: Center(
                        child: CircularProgressIndicator(
                          color: AppColors.primary,
                        ),
                      ),
                    )
                  else if (visibleEmployees.isEmpty)
                    EmptyState(
                      icon: Icons.people_outline_rounded,
                      title: _teamTab == 0
                          ? Tr.get('noEmployeesYet')
                          : (isDeLang
                              ? 'Keine ausgeschiedenen Mitarbeiter'
                              : 'No former employees'),
                      subtitle: _teamTab == 0
                          ? Tr.get('noEmployeesSub')
                          : (isDeLang
                              ? 'Ausgeschiedene Mitarbeiter erscheinen hier.'
                              : 'Employees marked as left appear here.'),
                    )
                  else
                    for (final emp in visibleEmployees)
                      _buildEmployeeTile(emp, isDeLang),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildEmployeeTile(PayrollEmployee emp, bool isDe) {
    final isAlert = emp.isDraft || emp.isDataMissing;
    String? badgeLabel;
    Color badgeBg = AppColors.background;
    Color badgeFg = AppColors.textSecondary;

    if (emp.isDraft) {
      badgeLabel = isDe ? 'Entwurf' : 'Draft';
      badgeBg = const Color(0xFFFEE2E2);
      badgeFg = const Color(0xFFB91C1C);
    } else if (emp.isDataMissing) {
      badgeLabel = isDe ? 'Daten fehlen' : 'Data missing';
      badgeBg = AppColors.accentGoldLight;
      badgeFg = AppColors.accentGoldDark;
    } else if (emp.isTransitionRange) {
      badgeLabel = isDe ? 'Übergangsbereich' : 'Transition range';
      badgeBg = AppColors.accentGoldLight;
      badgeFg = AppColors.accentGoldDark;
    } else if (!emp.isActive && (emp.leavingDate ?? '').isNotEmpty) {
      badgeLabel = emp.leavingDate!;
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: GestureDetector(
        onTap: () => _openEmployee(emp),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(
              color: isAlert ? const Color(0xFFFCA5A5) : AppColors.border,
            ),
          ),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: emp.isDraft
                      ? const Color(0xFF7F1D1D)
                      : (emp.isActive
                          ? const Color(0xFF1E293B)
                          : AppColors.textTertiary),
                  borderRadius: BorderRadius.circular(14),
                ),
                alignment: Alignment.center,
                child: Text(
                  emp.initials,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      emp.name,
                      style: TextStyle(
                        color: emp.isDraft
                            ? const Color(0xFFB91C1C)
                            : AppColors.textPrimary,
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      emp.isDraft
                          ? (isDe
                              ? 'Unvollständig – zum Fortsetzen tippen'
                              : 'Incomplete – tap to complete')
                          : (emp.isDataMissing
                              ? (isDe
                                  ? 'Sofortmeldung gesendet – Daten ergänzen'
                                  : 'Immediate notice sent – complete details')
                              : emp.subtitleSummary),
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
              if (badgeLabel != null) ...[
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: badgeBg,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    badgeLabel,
                    style: TextStyle(
                      color: badgeFg,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ],
              const SizedBox(width: 6),
              const Icon(
                Icons.chevron_right_rounded,
                color: AppColors.textSecondary,
                size: 20,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
