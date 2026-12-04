import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/admin_company_detail_model.dart';

class CompanyDetailsDetailPanel extends StatelessWidget {
  final AdminCompanyDetailItem item;
  final bool isDe;
  final bool isUpdating;
  final ValueChanged<String> onAssign;
  final ValueChanged<bool> onToggleAgenda;
  final VoidCallback onStartWorking;
  final VoidCallback onDone;
  final VoidCallback onAskClient;

  const CompanyDetailsDetailPanel({
    super.key,
    required this.item,
    required this.isDe,
    required this.isUpdating,
    required this.onAssign,
    required this.onToggleAgenda,
    required this.onStartWorking,
    required this.onDone,
    required this.onAskClient,
  });

  String _formatDate(String raw) {
    try {
      final dt = DateTime.parse(raw).toLocal();
      return '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}, ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
    } catch (_) {
      return raw;
    }
  }

  String _deadlineText() {
    if (item.diffHours < 0) {
      final h = item.diffHours.abs();
      return isDe ? '$h Std. überfällig' : '${h}h overdue';
    }
    if (item.diffHours <= 72) {
      return isDe ? '${item.diffHours} Std. übrig' : '${item.diffHours} h left';
    }
    final days = (item.diffHours / 24).ceil();
    return isDe ? '$days Tage übrig' : '$days days left';
  }

  Color get _urgencyColor {
    if (item.urgency == 'red') return const Color(0xFFDC2626);
    if (item.urgency == 'amber') return const Color(0xFFD97706);
    return const Color(0xFF64748B);
  }

  String _statusLabel() {
    switch (item.status) {
      case 'in_progress':
        return isDe ? 'In Bearbeitung' : 'In progress';
      case 'query':
        return isDe ? 'Rückfrage' : 'Query';
      case 'done':
        return isDe ? 'Erledigt' : 'Done';
      default:
        return isDe ? 'Neu' : 'New';
    }
  }

  @override
  Widget build(BuildContext context) {
    final assignees = const ['M. Niazi', 'Mustafa', 'Team Dubai'];
    final currentAssignee = assignees.contains(item.assignee) ? item.assignee : assignees.first;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // 1. Header Card (Client, Title, Deadline, Assignee)
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${item.clientName} · ${item.clientNumber}',
                style: const TextStyle(
                  color: AppColors.blueIcon,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                item.title,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    '${isDe ? 'Eingang' : 'Received'}: ${_formatDate(item.receivedAt)}',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5),
                  ),
                  Text(
                    '${isDe ? 'Frist' : 'Deadline'}: ${_formatDate(item.deadlineAt)}',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: _urgencyColor.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(7),
                    ),
                    child: Text(
                      _deadlineText(),
                      style: TextStyle(
                        color: _urgencyColor,
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.blueBox,
                      borderRadius: BorderRadius.circular(7),
                    ),
                    child: Text(
                      _statusLabel(),
                      style: const TextStyle(
                        color: AppColors.blueIcon,
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Text(
                    isDe ? 'Zuständig:' : 'Assignee:',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Container(
                    height: 34,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: DropdownButtonHideUnderline(
                      child: DropdownButton<String>(
                        value: currentAssignee,
                        icon: const Icon(Icons.keyboard_arrow_down_rounded, size: 18),
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                        ),
                        items: assignees
                            .map((a) => DropdownMenuItem(value: a, child: Text(a)))
                            .toList(),
                        onChanged: isUpdating
                            ? null
                            : (v) {
                                if (v != null) onAssign(v);
                              },
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 2. Submitted Data Card
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isDe ? 'Übermittelte Daten' : 'Submitted data',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 10),
              ...item.submittedData.map(
                (f) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        f.label,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Flexible(
                        child: Text(
                          f.value,
                          textAlign: TextAlign.right,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 3. Documents Chips
        if (item.documents.isNotEmpty) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isDe ? 'Dokumente' : 'Documents',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: item.documents.map((d) {
                    final exp = d.expiryInfo;
                    final isExpired = exp?.isExpired == true;
                    final isSoon = exp?.isExpiringSoon == true;
                    final hasExp = exp?.hasExpiry == true;
                    final dateStr = (exp?.formattedDate?.isNotEmpty == true)
                        ? exp!.formattedDate!
                        : (exp?.expiryDate ?? '');

                    final Color vBg = isExpired
                        ? AppColors.redBox
                        : isSoon
                            ? AppColors.orangeBox
                            : hasExp
                                ? AppColors.emeraldBox
                                : AppColors.surface;
                    final Color vFg = isExpired
                        ? AppColors.error
                        : isSoon
                            ? AppColors.orangeIcon
                            : hasExp
                                ? AppColors.emeraldIcon
                                : AppColors.textTertiary;
                    final String vText = isExpired
                        ? (isDe ? 'Abgelaufen $dateStr'.trim() : 'Expired $dateStr'.trim())
                        : isSoon
                            ? (isDe ? 'Läuft bald ab ($dateStr)' : 'Expiring ($dateStr)')
                            : hasExp && dateStr.isNotEmpty
                                ? (isDe ? 'Gültig bis $dateStr' : 'Valid until $dateStr')
                                : (isDe ? 'Dauergültig' : 'Permanent');

                    return Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: isExpired ? AppColors.error.withValues(alpha: 0.4) : AppColors.border,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.description_outlined, size: 15, color: AppColors.indigoIcon),
                          const SizedBox(width: 6),
                          Text(
                            d.filename,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(width: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: vBg,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              vText,
                              style: TextStyle(
                                color: vFg,
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],

        // 4. Process / Documents from the app Checklist + Actions
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isDe ? 'Bearbeitung · Dokumente aus der App' : 'Process · Documents from the app',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 10),
              ...item.checklist.map(
                (c) => Container(
                  margin: const EdgeInsets.only(bottom: 7),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.borderLight),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        c.label,
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.emeraldBox,
                          borderRadius: BorderRadius.circular(7),
                        ),
                        child: Text(
                          isDe ? 'erhalten' : c.status,
                          style: const TextStyle(
                            color: AppColors.emeraldIcon,
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),

              // Blue info note
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.blueBox,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.blueIcon.withValues(alpha: 0.25)),
                ),
                child: Text(
                  isDe
                      ? 'Nach Abschluss werden diese Dokumente in der Mandantenübersicht automatisch als „vorhanden – vom Mandanten“ markiert.'
                      : 'When done, these documents are ticked automatically in the client overview as "present – from client".',
                  style: const TextStyle(
                    color: AppColors.blueIcon,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              const SizedBox(height: 10),

              // Agenda & Power of Attorney Checkbox
              CheckboxListTile(
                value: item.agendaChecked,
                onChanged: isUpdating ? null : (v) => onToggleAgenda(v ?? false),
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                activeColor: const Color(0xFF10B981),
                title: Text(
                  isDe
                      ? 'Geprüft, Mandant in Agenda angelegt, Vollmacht abgelegt'
                      : 'Checked, client set up in Agenda, power of attorney filed',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(height: 8),

              // Action Buttons: Start working | Done | Ask client
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: isUpdating ? null : onStartWorking,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.textPrimary,
                        side: const BorderSide(color: AppColors.border),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      child: Text(
                        isDe ? 'Starten' : 'Start working',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: isUpdating ? null : onDone,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      child: Text(
                        isDe ? 'Erledigt' : 'Done',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: isUpdating ? null : onAskClient,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFF7C3AED),
                        side: BorderSide(color: const Color(0xFF7C3AED).withValues(alpha: 0.4)),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      child: Text(
                        isDe ? 'Rückfrage' : 'Ask client',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              // Violet "The client sees in the app" Box
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFF7C3AED).withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFF7C3AED).withValues(alpha: 0.3)),
                ),
                child: RichText(
                  text: TextSpan(
                    style: const TextStyle(fontSize: 12, color: Color(0xFF5B21B6)),
                    children: [
                      TextSpan(
                        text: isDe ? 'Mandant sieht in der App: ' : 'The client sees in the app: ',
                        style: const TextStyle(fontWeight: FontWeight.w900),
                      ),
                      TextSpan(
                        text: item.clientAppStatusText,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 5. History Audit Log Card
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isDe ? 'Verlauf' : 'History',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 10),
              ...item.history.map(
                (h) => Padding(
                  padding: const EdgeInsets.only(bottom: 7),
                  child: Row(
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: const BoxDecoration(
                          color: Color(0xFF10B981),
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        _formatDate(h.timestamp),
                        style: const TextStyle(
                          color: AppColors.textTertiary,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          h.action,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
