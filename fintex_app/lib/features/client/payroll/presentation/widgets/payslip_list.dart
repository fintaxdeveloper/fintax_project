import 'package:flutter/material.dart';
import 'package:open_filex/open_filex.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';

/// Payslips of one employee: month, net pay, transferred / paid in cash, date. Tap opens the PDF.
class EmployeePayslipList extends StatefulWidget {
  final String employeeId;
  final String clientId;
  final bool isDe;

  const EmployeePayslipList({
    super.key,
    required this.employeeId,
    required this.clientId,
    required this.isDe,
  });

  @override
  State<EmployeePayslipList> createState() => _EmployeePayslipListState();
}

class _EmployeePayslipListState extends State<EmployeePayslipList> {
  bool _loading = true;
  List<Map<String, dynamic>> _payslips = [];
  String? _opening;

  static const _monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  static const _monthsDe = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final list = await ApiService.fetchEmployeePayslips(widget.employeeId, clientId: widget.clientId);
    if (!mounted) return;
    setState(() {
      _payslips = list;
      _loading = false;
    });
  }

  String _period(String p) {
    final m = RegExp(r'^(\d{4})-(\d{1,2})').firstMatch(p);
    if (m == null) return p;
    final idx = int.parse(m.group(2)!) - 1;
    final names = widget.isDe ? _monthsDe : _monthsEn;
    return '${idx >= 0 && idx < 12 ? names[idx] : m.group(2)} ${m.group(1)}';
  }

  String _date(dynamic raw) {
    final s = (raw ?? '').toString();
    final d = DateTime.tryParse(s);
    if (d == null) return s;
    return '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';
  }

  String _money(dynamic v) {
    final n = v is num ? v.toDouble() : double.tryParse('${v ?? ''}');
    if (n == null) return '–';
    final parts = n.toStringAsFixed(2).split('.');
    final intPart = parts[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => widget.isDe ? '.' : ',');
    return widget.isDe ? '$intPart,${parts[1]} €' : '$intPart.${parts[1]} €';
  }

  String _payoutLine(Map<String, dynamic> p) {
    final isDe = widget.isDe;
    final cash = (p['payout_type'] ?? '').toString() == 'cash';
    final date = (p['receipt_date'] ?? '').toString().trim();
    if (cash) {
      return date.isNotEmpty ? (isDe ? 'bar ausgezahlt am ${_date(date)}' : 'paid in cash on ${_date(date)}') : (isDe ? 'bar' : 'paid in cash');
    }
    if (date.isNotEmpty) return isDe ? 'überwiesen am ${_date(date)}' : 'transferred on ${_date(date)}';
    return isDe ? 'Überweisung' : 'bank transfer';
  }

  Future<void> _open(Map<String, dynamic> p) async {
    final id = (p['id'] ?? '').toString();
    if (id.isEmpty || _opening != null) return;
    setState(() => _opening = id);
    final file = await ApiService.downloadPayslip(id, (p['file_name'] ?? 'payslip.pdf').toString());
    if (!mounted) return;
    setState(() => _opening = null);
    if (file == null) {
      AppSnackbar.error(context, widget.isDe ? 'Lohnabrechnung konnte nicht geladen werden' : 'Payslip could not be loaded');
      return;
    }
    await OpenFilex.open(file.path);
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          isDe ? 'Lohnabrechnungen' : 'Payslips',
          style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 10),
        Container(
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.border),
          ),
          child: _loading
              ? const Padding(
                  padding: EdgeInsets.all(18),
                  child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))),
                )
              : _payslips.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        isDe ? 'Noch keine Lohnabrechnungen.' : 'No payslips yet.',
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 13.5),
                      ),
                    )
                  : Column(
                      children: [
                        for (var i = 0; i < _payslips.length; i++) ...[
                          if (i > 0) const Divider(height: 1, color: AppColors.border),
                          InkWell(
                            onTap: () => _open(_payslips[i]),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              child: Row(
                                children: [
                                  Container(
                                    width: 40,
                                    height: 40,
                                    decoration: BoxDecoration(color: AppColors.background, borderRadius: BorderRadius.circular(20)),
                                    child: const Icon(Icons.description_outlined, color: AppColors.textSecondary, size: 20),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          _period((_payslips[i]['period'] ?? '').toString()),
                                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w800),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(_payoutLine(_payslips[i]), style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5)),
                                      ],
                                    ),
                                  ),
                                  if (_payslips[i]['net'] != null)
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                      decoration: BoxDecoration(color: AppColors.greenBox, borderRadius: BorderRadius.circular(8)),
                                      child: Text(
                                        '${isDe ? 'Netto' : 'Net'} ${_money(_payslips[i]['net'])}',
                                        style: const TextStyle(color: AppColors.greenIcon, fontSize: 12, fontWeight: FontWeight.w800),
                                      ),
                                    ),
                                  const SizedBox(width: 6),
                                  _opening == (_payslips[i]['id'] ?? '').toString()
                                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                                      : const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
        ),
      ],
    );
  }
}
