import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/calendar_appointment_model.dart';

class CalendarTopControls extends StatelessWidget {
  final CalendarScope scope;
  final CalendarViewMode viewMode;
  final CalendarTeamMember signedInMember;
  final List<CalendarTeamMember> members;
  final Set<String> visibleMemberIds;
  final String dateRangeLabel;
  final bool isDe;
  final ValueChanged<CalendarScope> onScopeChanged;
  final ValueChanged<CalendarViewMode> onViewModeChanged;
  final ValueChanged<CalendarTeamMember> onSignedInChanged;
  final ValueChanged<String> onToggleMember;
  final VoidCallback onPrev;
  final VoidCallback onToday;
  final VoidCallback onNext;
  final VoidCallback onAddAppointment;

  const CalendarTopControls({
    super.key,
    required this.scope,
    required this.viewMode,
    required this.signedInMember,
    required this.members,
    required this.visibleMemberIds,
    required this.dateRangeLabel,
    required this.isDe,
    required this.onScopeChanged,
    required this.onViewModeChanged,
    required this.onSignedInChanged,
    required this.onToggleMember,
    required this.onPrev,
    required this.onToday,
    required this.onNext,
    required this.onAddAppointment,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(24)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A0A4B4E),
            blurRadius: 14,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // 1. Mobile Header Row: Title + Signed-in selector + Add button
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      scope == CalendarScope.team
                          ? (isDe ? 'Team-Kalender' : 'Team Calendar')
                          : (isDe ? 'Mein Kalender' : 'My Calendar'),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.4,
                      ),
                    ),
                    const SizedBox(height: 3),
                    // Compact "Signed in as" inline selector
                    DropdownButtonHideUnderline(
                      child: DropdownButton<CalendarTeamMember>(
                        value: signedInMember,
                        isDense: true,
                        icon: const Icon(
                          Icons.keyboard_arrow_down_rounded,
                          size: 16,
                          color: AppColors.primary,
                        ),
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                        items: members
                            .map(
                              (m) => DropdownMenuItem(
                                value: m,
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Container(
                                      width: 7,
                                      height: 7,
                                      decoration: BoxDecoration(
                                        color: m.color,
                                        shape: BoxShape.circle,
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Text(m.displayWithLocation),
                                  ],
                                ),
                              ),
                            )
                            .toList(),
                        onChanged: (val) {
                          if (val != null) onSignedInChanged(val);
                        },
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton.icon(
                onPressed: onAddAppointment,
                icon: const Icon(Icons.add_rounded, size: 18),
                label: Text(
                  isDe ? 'Termin' : 'New',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF10B981),
                  foregroundColor: Colors.white,
                  elevation: 0,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ],
          ),

          const SizedBox(height: 12),

          // 2. Scope (Team / My) + View Mode (Week / Month / List) Row
          Row(
            children: [
              // Scope pill
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _pillTab(
                      label: isDe ? 'Team' : 'Team',
                      active: scope == CalendarScope.team,
                      onTap: () => onScopeChanged(CalendarScope.team),
                    ),
                    _pillTab(
                      label: isDe ? 'Mein' : 'My',
                      active: scope == CalendarScope.personal,
                      onTap: () => onScopeChanged(CalendarScope.personal),
                    ),
                  ],
                ),
              ),
              const Spacer(),
              // View mode pill
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _pillTab(
                      label: isDe ? 'Woche' : 'Week',
                      active: viewMode == CalendarViewMode.week,
                      onTap: () => onViewModeChanged(CalendarViewMode.week),
                    ),
                    _pillTab(
                      label: isDe ? 'Monat' : 'Month',
                      active: viewMode == CalendarViewMode.month,
                      onTap: () => onViewModeChanged(CalendarViewMode.month),
                    ),
                    _pillTab(
                      label: isDe ? 'Liste' : 'List',
                      active: viewMode == CalendarViewMode.list,
                      onTap: () => onViewModeChanged(CalendarViewMode.list),
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 10),

          // 3. Spacious Date Navigation Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.borderLight),
            ),
            child: Row(
              children: [
                _navIconBtn(Icons.chevron_left_rounded, onPrev),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    dateRangeLabel,
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                InkWell(
                  onTap: onToday,
                  borderRadius: BorderRadius.circular(8),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: AppColors.primaryLight,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      isDe ? 'Heute' : 'Today',
                      style: const TextStyle(
                        color: AppColors.primary,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                _navIconBtn(Icons.chevron_right_rounded, onNext),
              ],
            ),
          ),

          // 4. Member Filter Pills + Local Time Tag
          if (scope == CalendarScope.team) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    child: Row(
                      children: members.map((m) {
                        final active = visibleMemberIds.contains(m.id);
                        return Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: InkWell(
                            onTap: () => onToggleMember(m.id),
                            borderRadius: BorderRadius.circular(20),
                            child: AnimatedContainer(
                              duration: const Duration(milliseconds: 160),
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
                              decoration: BoxDecoration(
                                color: active
                                    ? m.color.withValues(alpha: 0.1)
                                    : AppColors.background,
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(
                                  color: active
                                      ? m.color.withValues(alpha: 0.5)
                                      : AppColors.border,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    width: 7.5,
                                    height: 7.5,
                                    decoration: BoxDecoration(
                                      color: active ? m.color : AppColors.textTertiary,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    m.name,
                                    style: TextStyle(
                                      color: active ? AppColors.textPrimary : AppColors.textTertiary,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.public_rounded, size: 12, color: AppColors.textTertiary),
                    SizedBox(width: 3),
                    Text(
                      'Hanau',
                      style: TextStyle(
                        color: AppColors.textTertiary,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _pillTab({
    required String label,
    required bool active,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          color: active ? AppColors.primary : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
          boxShadow: active
              ? [
                  BoxShadow(
                    color: AppColors.primary.withValues(alpha: 0.2),
                    blurRadius: 6,
                    offset: const Offset(0, 2),
                  ),
                ]
              : null,
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textSecondary,
            fontSize: 12,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
    );
  }

  Widget _navIconBtn(IconData icon, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(9),
      child: Container(
        width: 30,
        height: 30,
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: AppColors.border),
        ),
        child: Icon(icon, size: 18, color: AppColors.textPrimary),
      ),
    );
  }
}
