# Generated from /Users/bin.chen/GitHub/hermes-team/daydayos/scripts/formula/DbaseFormula.g4 by ANTLR 4.13.2
from antlr4 import *
if "." in __name__:
    from .DbaseFormulaParser import DbaseFormulaParser
else:
    from DbaseFormulaParser import DbaseFormulaParser

# This class defines a complete generic visitor for a parse tree produced by DbaseFormulaParser.

class DbaseFormulaVisitor(ParseTreeVisitor):

    # Visit a parse tree produced by DbaseFormulaParser#formula.
    def visitFormula(self, ctx:DbaseFormulaParser.FormulaContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#expr.
    def visitExpr(self, ctx:DbaseFormulaParser.ExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#orExpr.
    def visitOrExpr(self, ctx:DbaseFormulaParser.OrExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#andExpr.
    def visitAndExpr(self, ctx:DbaseFormulaParser.AndExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#notExpr.
    def visitNotExpr(self, ctx:DbaseFormulaParser.NotExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#cmpExpr.
    def visitCmpExpr(self, ctx:DbaseFormulaParser.CmpExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#concatExpr.
    def visitConcatExpr(self, ctx:DbaseFormulaParser.ConcatExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#addExpr.
    def visitAddExpr(self, ctx:DbaseFormulaParser.AddExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#mulExpr.
    def visitMulExpr(self, ctx:DbaseFormulaParser.MulExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#unaryExpr.
    def visitUnaryExpr(self, ctx:DbaseFormulaParser.UnaryExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#ParenExpr.
    def visitParenExpr(self, ctx:DbaseFormulaParser.ParenExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#CallExpr.
    def visitCallExpr(self, ctx:DbaseFormulaParser.CallExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#FieldExpr.
    def visitFieldExpr(self, ctx:DbaseFormulaParser.FieldExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#VarExpr.
    def visitVarExpr(self, ctx:DbaseFormulaParser.VarExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#LiteralExpr.
    def visitLiteralExpr(self, ctx:DbaseFormulaParser.LiteralExprContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#funcCall.
    def visitFuncCall(self, ctx:DbaseFormulaParser.FuncCallContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#funcName.
    def visitFuncName(self, ctx:DbaseFormulaParser.FuncNameContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#argList.
    def visitArgList(self, ctx:DbaseFormulaParser.ArgListContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#fieldRef.
    def visitFieldRef(self, ctx:DbaseFormulaParser.FieldRefContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#NumberLit.
    def visitNumberLit(self, ctx:DbaseFormulaParser.NumberLitContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#StringLit.
    def visitStringLit(self, ctx:DbaseFormulaParser.StringLitContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#TrueLit.
    def visitTrueLit(self, ctx:DbaseFormulaParser.TrueLitContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#FalseLit.
    def visitFalseLit(self, ctx:DbaseFormulaParser.FalseLitContext):
        return self.visitChildren(ctx)


    # Visit a parse tree produced by DbaseFormulaParser#NullLit.
    def visitNullLit(self, ctx:DbaseFormulaParser.NullLitContext):
        return self.visitChildren(ctx)



del DbaseFormulaParser