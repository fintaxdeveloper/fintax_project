import 'package:flutter/material.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/master_records_screen.dart' as legacy;

class MasterRecordsScreen extends StatelessWidget {
  final UserModel user;

  const MasterRecordsScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    return legacy.MasterRecordsScreen(user: user);
  }
}
