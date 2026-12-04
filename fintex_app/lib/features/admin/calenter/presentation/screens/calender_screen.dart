import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../models/calendar_appointment_model.dart';
import '../widgets/add_appointment_sheet.dart';
import '../widgets/calendar_list_view.dart';
import '../widgets/calendar_month_view.dart';
import '../widgets/calendar_top_controls.dart';
import '../widgets/calendar_week_grid.dart';

class CalenderScreen extends StatefulWidget {
  const CalenderScreen({super.key});

  @override
  State<CalenderScreen> createState() => _CalenderScreenState();
}

class _CalenderScreenState extends State<CalenderScreen> {
  CalendarScope _scope = CalendarScope.team;
  CalendarViewMode _viewMode = CalendarViewMode.week;

  final List<CalendarTeamMember> _members = CalendarSeedData.members;
  late CalendarTeamMember _signedInMember = _members[1]; // Mustafa (Hanau)
  final Set<String> _visibleMemberIds = {'niazi', 'mustafa', 'dubai'};

  // Default week: current week (Monday..Sunday)
  late DateTime _weekStart;
  final DateTime _today = DateTime.now();
  final List<CalendarAppointment> _appointments = CalendarSeedData.initialAppointments();

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    final diffToMon = now.weekday == DateTime.sunday ? -6 : DateTime.monday - now.weekday;
    _weekStart = DateTime(now.year, now.month, now.day + diffToMon);
    _fetchLiveEvents();
  }

  Future<void> _fetchLiveEvents() async {
    final personName = _signedInMember.name;
    final view = _scope == CalendarScope.team ? 'team' : 'my';
    final raw = await ApiService.getAdminCalendarEvents(view: view, person: personName);
    if (!mounted || raw == null) return;

    final mapped = <CalendarAppointment>[];
    for (final ev in raw) {
      try {
        final start = DateTime.parse(ev['start_utc'].toString()).toLocal();
        final end = DateTime.parse(ev['end_utc'].toString()).toLocal();
        final dur = end.difference(start).inMinutes.clamp(15, 480);
        final primary = ev['primary_person']?.toString() ?? 'M. Niazi';
        final memberId = primary == 'Mustafa'
            ? 'mustafa'
            : primary == 'Team Dubai'
                ? 'dubai'
                : 'niazi';
        final colorHex = (ev['color_hex']?.toString() ?? '#2563EB').replaceAll('#', '');
        final colorVal = int.tryParse('FF$colorHex', radix: 16) ?? 0xFF3B82F6;

        mapped.add(CalendarAppointment(
          id: ev['id']?.toString() ?? '',
          title: ev['title']?.toString() ?? '',
          date: DateTime(start.year, start.month, start.day),
          startHour: start.hour,
          startMinute: start.minute,
          durationMinutes: dur,
          memberId: memberId,
          color: Color(colorVal),
          isBusy: ev['masked_busy'] == true,
        ));
      } catch (_) {}
    }
    if (mapped.isNotEmpty) {
      setState(() {
        _appointments
          ..clear()
          ..addAll(mapped);
      });
    }
  }

  void _shiftRange(int delta) {
    setState(() {
      if (_viewMode == CalendarViewMode.month) {
        _weekStart = DateTime(_weekStart.year, _weekStart.month + delta, 1);
      } else {
        _weekStart = _weekStart.add(Duration(days: 7 * delta));
      }
    });
  }

  void _goToday() {
    final now = DateTime.now();
    final diffToMon = now.weekday == DateTime.sunday ? -6 : DateTime.monday - now.weekday;
    setState(() {
      _weekStart = DateTime(now.year, now.month, now.day + diffToMon);
    });
  }

  String _rangeLabel(bool isDe) {
    if (_viewMode == CalendarViewMode.month) {
      const monthsDe = [
        'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
        'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
      ];
      const monthsEn = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      final m = isDe ? monthsDe[_weekStart.month - 1] : monthsEn[_weekStart.month - 1];
      return '$m ${_weekStart.year}';
    }
    final end = _weekStart.add(const Duration(days: 6));
    final sDay = _weekStart.day.toString().padLeft(2, '0');
    final sMon = _weekStart.month.toString().padLeft(2, '0');
    final eDay = end.day.toString().padLeft(2, '0');
    final eMon = end.month.toString().padLeft(2, '0');
    return isDe ? 'Mo $sDay/$sMon – So $eDay/$eMon' : 'Mon $sDay/$sMon – Sun $eDay/$eMon';
  }

  Future<void> _openAddAppointment(bool isDe) async {
    final created = await showModalBottomSheet<CalendarAppointment>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AddAppointmentSheet(
        initialDate: _today,
        members: _members,
        defaultMember: _signedInMember,
        isDe: isDe,
      ),
    );

    if (created != null && mounted) {
      setState(() => _appointments.add(created));
      final startLocal = DateTime(
        created.date.year,
        created.date.month,
        created.date.day,
        created.startHour,
        created.startMinute,
      );
      final endLocal = startLocal.add(Duration(minutes: created.durationMinutes));
      final personName = created.memberId == 'mustafa'
          ? 'Mustafa'
          : created.memberId == 'dubai'
              ? 'Team Dubai'
              : 'M. Niazi';
      await ApiService.createAdminCalendarEvent({
        'title': created.title,
        'start_utc': startLocal.toUtc().toIso8601String(),
        'end_utc': endLocal.toUtc().toIso8601String(),
        'type': created.isBusy ? 'Private' : 'At the office',
        'people': [personName],
        'is_private': created.isBusy,
        'created_by': _signedInMember.name,
      });
      _fetchLiveEvents();
      if (mounted) {
        AppSnackbar.success(
          context,
          isDe ? 'Termin "${created.title}" gespeichert' : 'Appointment "${created.title}" added',
        );
      }
    }
  }

  void _showAppointmentDetail(CalendarAppointment apt, bool isDe) {
    final member = _members.firstWhere(
      (m) => m.id == apt.memberId,
      orElse: () => _signedInMember,
    );
    showDialog<void>(
      context: context,
      builder: (ctx) => Dialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Top Banner
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: apt.color,
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [
                    apt.color,
                    apt.color.withValues(alpha: 0.85),
                  ],
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.25),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.schedule_rounded, color: Colors.white, size: 14),
                            const SizedBox(width: 5),
                            Text(
                              '${apt.timeLabel} (${apt.durationMinutes} min)',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Spacer(),
                      IconButton(
                        onPressed: () => Navigator.pop(ctx),
                        icon: const Icon(Icons.close_rounded, color: Colors.white, size: 20),
                        padding: EdgeInsets.zero,
                        constraints: const BoxConstraints(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Text(
                    apt.title,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ],
              ),
            ),
            // Body Content
            Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _detailRow(
                    icon: Icons.calendar_today_rounded,
                    title: isDe ? 'Datum' : 'Date',
                    value: '${apt.date.day.toString().padLeft(2, '0')}/${apt.date.month.toString().padLeft(2, '0')}/${apt.date.year}',
                  ),
                  const SizedBox(height: 14),
                  _detailRow(
                    icon: Icons.person_outline_rounded,
                    title: isDe ? 'Zugewiesen an' : 'Assigned to',
                    value: member.displayWithLocation,
                  ),
                ],
              ),
            ),
            // Action Buttons
            Container(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        setState(() => _appointments.removeWhere((e) => e.id == apt.id));
                        Navigator.pop(ctx);
                        await ApiService.deleteAdminCalendarEvent(apt.id);
                        if (mounted) {
                          AppSnackbar.info(context, isDe ? 'Termin entfernt' : 'Appointment removed');
                        }
                      },
                      icon: const Icon(Icons.delete_outline_rounded, size: 18),
                      label: Text(isDe ? 'Löschen' : 'Delete'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.error,
                        side: const BorderSide(color: AppColors.errorLight),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => Navigator.pop(ctx),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(
                        isDe ? 'Schließen' : 'Close',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _detailRow({required IconData icon, required String title, required String value}) {
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: AppColors.primaryLight,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, size: 18, color: AppColors.primary),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  color: AppColors.textTertiary,
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                value,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        final filteredAppointments = _appointments.where((apt) {
          if (_scope == CalendarScope.personal) {
            return apt.memberId == _signedInMember.id;
          }
          return _visibleMemberIds.contains(apt.memberId);
        }).toList();

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            bottom: false,
            child: Column(
              children: [
                // 1. Header & Top Controls Bar
                CalendarTopControls(
                  scope: _scope,
                  viewMode: _viewMode,
                  signedInMember: _signedInMember,
                  members: _members,
                  visibleMemberIds: _visibleMemberIds,
                  dateRangeLabel: _rangeLabel(isDe),
                  isDe: isDe,
                  onScopeChanged: (s) => setState(() => _scope = s),
                  onViewModeChanged: (v) => setState(() => _viewMode = v),
                  onSignedInChanged: (m) => setState(() => _signedInMember = m),
                  onToggleMember: (id) {
                    setState(() {
                      if (_visibleMemberIds.contains(id) && _visibleMemberIds.length > 1) {
                        _visibleMemberIds.remove(id);
                      } else {
                        _visibleMemberIds.add(id);
                      }
                    });
                  },
                  onPrev: () => _shiftRange(-1),
                  onToday: _goToday,
                  onNext: () => _shiftRange(1),
                  onAddAppointment: () => _openAddAppointment(isDe),
                ),

                // 2. Modular Calendar View (Week / Month / List)
                Expanded(
                  child: switch (_viewMode) {
                    CalendarViewMode.week => CalendarWeekGrid(
                        weekStart: _weekStart,
                        today: _today,
                        appointments: filteredAppointments,
                        isDe: isDe,
                        onAppointmentTap: (apt) => _showAppointmentDetail(apt, isDe),
                      ),
                    CalendarViewMode.month => CalendarMonthView(
                        focusedMonth: _weekStart,
                        appointments: filteredAppointments,
                        isDe: isDe,
                        onAppointmentTap: (apt) => _showAppointmentDetail(apt, isDe),
                      ),
                    CalendarViewMode.list => CalendarListView(
                        appointments: filteredAppointments,
                        members: _members,
                        isDe: isDe,
                        onAppointmentTap: (apt) => _showAppointmentDetail(apt, isDe),
                      ),
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
