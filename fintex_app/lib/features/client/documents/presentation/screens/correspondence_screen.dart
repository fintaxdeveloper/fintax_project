import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/action_needed_card.dart';
import '../widgets/correspondence_letter_card.dart';
import 'letter_detail_screen.dart';
import 'upload_letter_screen.dart';

class CorrespondenceScreen extends StatefulWidget {
  final UserModel user;
  const CorrespondenceScreen({super.key, required this.user});

  @override
  State<CorrespondenceScreen> createState() => _CorrespondenceScreenState();
}

class _CorrespondenceScreenState extends State<CorrespondenceScreen> {
  int _selectedFilterTab = 0; // 0: All, 1: Tax office, 2: Health insurer, 3: BG, 4: City
  final _searchCtrl = TextEditingController();
  bool _loading = true;
  List<Map<String, dynamic>> _letters = [];

  @override
  void initState() {
    super.initState();
    _searchCtrl.addListener(() => setState(() {}));
    _loadLetters();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadLetters() async {
    setState(() => _loading = true);
    final rows = await ApiService.fetchCorrespondence(clientId: widget.user.id);
    if (!mounted) return;
    setState(() {
      _letters = rows;
      _loading = false;
    });
  }

  String _formatDate(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    final s = iso.split('T').first;
    final parts = s.split('-');
    if (parts.length == 3) {
      return '${parts[2]}/${parts[1]}/${parts[0]}';
    }
    return s;
  }

  String _formatAmount(dynamic val) {
    if (val == null) return '';
    final n = val is num ? val.toDouble() : double.tryParse(val.toString());
    if (n == null || n <= 0) return '';
    final fixed = n.toStringAsFixed(2);
    final parts = fixed.split('.');
    final intPart = parts[0].replaceAllMapped(
      RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'),
      (m) => '${m[1]},',
    );
    return '$intPart.${parts[1]} €';
  }

  int? _daysUntil(String? iso) {
    if (iso == null || iso.isEmpty) return null;
    final dt = DateTime.tryParse(iso.split('T').first);
    if (dt == null) return null;
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final target = DateTime(dt.year, dt.month, dt.day);
    return target.difference(today).inDays;
  }

  String _localizedSender(String raw, bool isDe) {
    final lower = raw.toLowerCase();
    if (lower.contains('health') || lower.contains('kranken')) {
      return isDe ? 'Krankenkasse' : 'Health insurer';
    }
    if (lower.contains('employer') || lower.contains('berufsgenossenschaft')) {
      return isDe ? 'Berufsgenossenschaft' : 'Employers’ liability insurance';
    }
    if (lower.contains('city') || lower.contains('municipality') || lower.contains('stadt') || lower.contains('gemeinde')) {
      return isDe ? 'Stadt / Gemeinde' : 'City / municipality';
    }
    return isDe ? 'Finanzamt' : 'Tax office';
  }

  String _localizedWhatToDo(String? raw, bool isDe) {
    final lower = (raw ?? '').toLowerCase();
    if (lower.contains('check') || lower.contains('prüf')) {
      return isDe ? 'Bitte prüfen' : 'Please check';
    }
    if (lower.contains('info')) {
      return isDe ? 'Nur zur Information' : 'For information only';
    }
    return isDe ? 'Bitte antworten' : 'Please reply';
  }

  Future<void> _openDetail(Map<String, dynamic> letter, bool isDe) async {
    final statusStr = (letter['status'] ?? 'NEW').toString().toUpperCase();
    final statusIdx = statusStr == 'DONE' ? 2 : ((statusStr == 'IN_PROGRESS' || statusStr == 'QUERY') ? 1 : 0);
    final amtStr = _formatAmount(letter['amount_to_pay']);
    final isPaid = letter['is_paid'] == true;
    final days = _daysUntil(letter['deadline']?.toString());
    final daysBadge = days != null && statusIdx < 2
        ? (isDe ? 'Noch ${days < 0 ? 0 : days} Tage' : '${days < 0 ? 0 : days} days left')
        : null;

    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => LetterDetailScreen(
          user: widget.user,
          letterId: letter['id']?.toString(),
          documentId: letter['document_id']?.toString(),
          title: (letter['letter_type'] ?? 'Official Letter').toString(),
          subtitle: _localizedSender((letter['sender_category'] ?? letter['sender'] ?? 'Tax office').toString(), isDe),
          dateOfLetter: _formatDate(letter['letter_date']?.toString()),
          receivedDate: _formatDate(letter['received_date']?.toString()),
          referenceNo: (letter['reference_no'] ?? letter['tax_number'] ?? '—').toString(),
          deadline: letter['deadline'] != null ? _formatDate(letter['deadline']?.toString()) : '—',
          whatToDo: _localizedWhatToDo(letter['what_to_do']?.toString(), isDe),
          statusIndex: statusIdx,
          replyMessage: letter['fintax_reply']?.toString(),
          toPay: amtStr.isNotEmpty ? amtStr : null,
          dueOn: _formatDate((letter['due_date'] ?? letter['deadline'])?.toString()),
          isPaid: isPaid,
          daysLeftBadge: daysBadge,
          hasOpenQuery: letter['has_open_query'] == true || statusStr == 'QUERY',
          queryMessage: letter['query_message']?.toString(),
          queryBy: letter['query_by']?.toString(),
          queryAt: letter['query_at']?.toString(),
          clientAnswer: letter['client_answer']?.toString(),
          clientAnswerAt: letter['client_answer_at']?.toString(),
        ),
      ),
    );
    _loadLetters();
  }

  bool _matchesCategoryTab(Map<String, dynamic> letter) {
    if (_selectedFilterTab == 0) return true;
    final cat = '${letter['sender_category'] ?? ''} ${letter['sender'] ?? ''} ${letter['initials'] ?? ''}'.toLowerCase();
    switch (_selectedFilterTab) {
      case 1:
        return cat.contains('tax') || cat.contains('finanzamt') || cat.contains('fa');
      case 2:
        return cat.contains('health') || cat.contains('kranken') || cat.contains('kk');
      case 3:
        return cat.contains('employer') || cat.contains('berufsgenossenschaft') || cat.contains('bg');
      case 4:
        return cat.contains('city') || cat.contains('municipality') || cat.contains('stadt') || cat.contains('st');
      default:
        return true;
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        final openLetters = _letters.where((l) => (l['status'] ?? 'NEW').toString().toUpperCase() != 'DONE').toList();
        final archiveLetters = _letters.where((l) {
          final isDone = (l['status'] ?? 'NEW').toString().toUpperCase() == 'DONE';
          if (!isDone) return false;
          if (!_matchesCategoryTab(l)) return false;
          final q = _searchCtrl.text.trim().toLowerCase();
          if (q.isEmpty) return true;
          final hay = '${l['letter_type'] ?? ''} ${l['sender'] ?? ''} ${l['reference_no'] ?? ''}'.toLowerCase();
          return hay.contains(q);
        }).toList();

        // queries from FinTax first, then by deadline
        openLetters.sort((a, b) {
          final qa = (a['status'] ?? '').toString().toUpperCase() == 'QUERY' ? 0 : 1;
          final qb = (b['status'] ?? '').toString().toUpperCase() == 'QUERY' ? 0 : 1;
          if (qa != qb) return qa - qb;
          final da = _daysUntil(a['deadline']?.toString()) ?? 99999;
          final db = _daysUntil(b['deadline']?.toString()) ?? 99999;
          return da - db;
        });
        final actionEntries = openLetters.map((l) {
          if ((l['status'] ?? '').toString().toUpperCase() == 'QUERY') {
            return ActionNeededEntry(
              title: (l['letter_type'] ?? 'Letter').toString(),
              subtitle: isDe ? 'Rückfrage von FinTax – bitte antworten' : 'Query from FinTax – please answer',
              dotColor: const Color(0xFFDC2626),
              onTap: () => _openDetail(l, isDe),
            );
          }
          final amtStr = _formatAmount(l['amount_to_pay']);
          final isPaid = l['is_paid'] == true;
          final days = _daysUntil(l['deadline']?.toString());
          final daysStr = days != null ? (isDe ? 'Noch ${days < 0 ? 0 : days} Tage' : '${days < 0 ? 0 : days} days left') : '';
          final sub = (amtStr.isNotEmpty && !isPaid)
              ? (isDe
                  ? 'Bitte zahlen: $amtStr bis ${_formatDate((l['due_date'] ?? l['deadline'])?.toString())}'
                  : 'Please pay: $amtStr by ${_formatDate((l['due_date'] ?? l['deadline'])?.toString())}')
              : '${isDe ? 'Frist' : 'Deadline'}: ${_formatDate(l['deadline']?.toString())}${daysStr.isNotEmpty ? ' • $daysStr' : ''}';
          return ActionNeededEntry(
            title: (l['letter_type'] ?? 'Letter').toString(),
            subtitle: sub,
            dotColor: (amtStr.isNotEmpty && !isPaid) ? const Color(0xFFD97706) : const Color(0xFFDC2626),
            onTap: () => _openDetail(l, isDe),
          );
        }).toList();

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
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
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Schriftverkehr' : 'Correspondence',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _loading
                      ? const Center(child: CircularProgressIndicator())
                      : RefreshIndicator(
                          onRefresh: _loadLetters,
                          child: ListView(
                            physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
                            children: [
                              if (actionEntries.isNotEmpty) ...[
                                ActionNeededCardWidget(
                                  count: actionEntries.length,
                                  items: actionEntries,
                                  onTap: () => _openDetail(openLetters.first, isDe),
                                  isDe: isDe,
                                ),
                                const SizedBox(height: 16),
                              ],
                              // Upload letter banner card
                              GestureDetector(
                                onTap: () async {
                                  final uploaded = await Navigator.push<bool>(
                                    context,
                                    MaterialPageRoute(builder: (_) => UploadLetterScreen(user: widget.user)),
                                  );
                                  if (uploaded == true) {
                                    _loadLetters();
                                  }
                                },
                                child: Container(
                                  padding: const EdgeInsets.all(18),
                                  decoration: BoxDecoration(
                                    color: AppColors.surface,
                                    borderRadius: BorderRadius.circular(22),
                                    border: Border.all(color: AppColors.emeraldIcon, width: 1.5),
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
                                        child: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon, size: 24),
                                      ),
                                      const SizedBox(width: 14),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              isDe ? 'Brief hochladen' : 'Upload letter',
                                              style: const TextStyle(
                                                color: AppColors.textPrimary,
                                                fontSize: 16,
                                                fontWeight: FontWeight.w800,
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              isDe
                                                  ? 'Foto machen, wir lesen Absender, Frist und Betrag'
                                                  : 'Take a photo, we read sender, deadline and amount',
                                              style: const TextStyle(
                                                color: AppColors.textSecondary,
                                                fontSize: 12.5,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary, size: 22),
                                    ],
                                  ),
                                ),
                              ),
                              const SizedBox(height: 24),
                              Text(
                                isDe ? 'Offene Briefe' : 'Open letters',
                                style: const TextStyle(
                                  color: AppColors.textPrimary,
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 12),
                              if (openLetters.isEmpty)
                                Container(
                                  padding: const EdgeInsets.all(20),
                                  decoration: BoxDecoration(
                                    color: AppColors.surface,
                                    borderRadius: BorderRadius.circular(18),
                                    border: Border.all(color: AppColors.border),
                                  ),
                                  child: Text(
                                    isDe ? 'Keine offenen Briefe.' : 'No open letters.',
                                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 13.5),
                                  ),
                                )
                              else
                                for (final l in openLetters)
                                  Builder(
                                    builder: (context) {
                                      final statusStr = (l['status'] ?? 'NEW').toString().toUpperCase();
                                      final isInProg = statusStr == 'IN_PROGRESS' || statusStr == 'QUERY';
                                      final isQuery = statusStr == 'QUERY';
                                      final days = _daysUntil(l['deadline']?.toString());
                                      final daysText = days != null
                                          ? (isDe ? 'Noch ${days < 0 ? 0 : days} Tage' : '${days < 0 ? 0 : days} days left')
                                          : null;
                                      final amtStr = _formatAmount(l['amount_to_pay']);
                                      final senderLoc = _localizedSender(
                                        (l['sender_category'] ?? l['sender'] ?? 'Tax office').toString(),
                                        isDe,
                                      );
                                      return CorrespondenceLetterCardWidget(
                                        initials: (l['initials'] ?? 'FA').toString(),
                                        title: (l['letter_type'] ?? 'Letter').toString(),
                                        subtitle: '$senderLoc • ${_formatDate(l['letter_date']?.toString())}',
                                        toPay: amtStr.isNotEmpty ? amtStr : null,
                                        timeBadge: daysText,
                                        timeBadgeColor: (days != null && days <= 7)
                                            ? const Color(0xFFDC2626)
                                            : const Color(0xFFD97706),
                                        statusBadge: isQuery
                                            ? (isDe ? 'Rückfrage' : 'Query')
                                            : isInProg
                                            ? (isDe ? 'In Bearbeitung' : 'In progress')
                                            : (isDe ? 'Neu' : 'New'),
                                        statusBadgeColor: isQuery
                                            ? const Color(0xFFB91C1C)
                                            : (isInProg ? const Color(0xFF1E3A8A) : const Color(0xFF334155)),
                                        onTap: () => _openDetail(l, isDe),
                                        isDe: isDe,
                                      );
                                    },
                                  ),
                              const SizedBox(height: 20),
                              Text(
                                isDe ? 'Archiv' : 'Archive',
                                style: const TextStyle(
                                  color: AppColors.textPrimary,
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 12),
                              TextField(
                                controller: _searchCtrl,
                                decoration: InputDecoration(
                                  hintText: isDe
                                      ? 'Suchen: Absender, Aktenzeichen, Betreff'
                                      : 'Search: sender, reference, subject',
                                  hintStyle: TextStyle(color: AppColors.textSecondary.withValues(alpha: 0.4)),
                                  filled: true,
                                  fillColor: AppColors.surface,
                                  prefixIcon: const Icon(Icons.search_rounded, color: AppColors.textSecondary),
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
                              SingleChildScrollView(
                                scrollDirection: Axis.horizontal,
                                physics: const BouncingScrollPhysics(),
                                child: Row(
                                  children: [
                                    _filterChip(0, isDe ? 'Alle' : 'All'),
                                    const SizedBox(width: 8),
                                    _filterChip(1, isDe ? 'Finanzamt' : 'Tax office'),
                                    const SizedBox(width: 8),
                                    _filterChip(2, isDe ? 'Krankenkasse' : 'Health insurer'),
                                    const SizedBox(width: 8),
                                    _filterChip(3, isDe ? 'Berufsgenossenschaft' : 'Employers’ liability insurance'),
                                    const SizedBox(width: 8),
                                    _filterChip(4, isDe ? 'Stadt / Gemeinde' : 'City / municipality'),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 16),
                              for (final l in archiveLetters)
                                Builder(
                                  builder: (context) {
                                    final amtStr = _formatAmount(l['amount_to_pay']);
                                    final isPaid = l['is_paid'] == true;
                                    final senderLoc = _localizedSender(
                                      (l['sender_category'] ?? l['sender'] ?? 'Tax office').toString(),
                                      isDe,
                                    );
                                    final payLabel = amtStr.isNotEmpty
                                        ? '$amtStr${isPaid ? (isDe ? ' • Bezahlt' : ' • Paid') : ''}'
                                        : null;
                                    return CorrespondenceLetterCardWidget(
                                      initials: (l['initials'] ?? 'FA').toString(),
                                      title: (l['letter_type'] ?? 'Letter').toString(),
                                      subtitle: '$senderLoc • ${_formatDate(l['letter_date']?.toString())}',
                                      toPay: payLabel,
                                      statusBadge: isDe ? 'Erledigt' : 'Done',
                                      statusBadgeColor: AppColors.success,
                                      onTap: () => _openDetail(l, isDe),
                                      isDe: isDe,
                                    );
                                  },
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

  Widget _filterChip(int index, String label) {
    final active = _selectedFilterTab == index;
    return GestureDetector(
      onTap: () => setState(() => _selectedFilterTab = index),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: active ? AppColors.textPrimary : AppColors.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: active ? AppColors.textPrimary : AppColors.border),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textPrimary,
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
    );
  }
}
