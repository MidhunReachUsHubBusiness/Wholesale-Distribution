from django.contrib import admin

from .models import (
    BankStatementLine,
    CashBankAccount,
    ExpenseVoucher,
    FiscalPeriod,
    JournalEntry,
    JournalLine,
    LedgerAccount,
)

admin.site.register(LedgerAccount)
admin.site.register(FiscalPeriod)
admin.site.register(JournalEntry)
admin.site.register(JournalLine)
admin.site.register(CashBankAccount)
admin.site.register(BankStatementLine)
admin.site.register(ExpenseVoucher)
