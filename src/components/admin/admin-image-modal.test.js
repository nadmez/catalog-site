import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdminImageModal from "@/components/admin/AdminImageModal";

describe("AdminImageModal (direct URL / relative asset path)", () => {
  it("renders nothing when closed", () => {
    render(<AdminImageModal open={false} mode="add" productSlug="avize" />);
    expect(screen.queryByTestId("admin-image-modal")).not.toBeInTheDocument();
  });

  it("saves an external https:// image URL directly via onSaved", () => {
    const onSaved = vi.fn();
    render(
      <AdminImageModal
        open={true}
        mode="add"
        productSlug="avize"
        onSaved={onSaved}
      />
    );

    const input = screen.getByTestId("admin-image-url-input");
    fireEvent.change(input, {
      target: { value: "  https://cdn.example.com/avize.webp  " },
    });

    const preview = screen.getByTestId("admin-image-preview");
    expect(preview).toHaveAttribute(
      "src",
      "https://cdn.example.com/avize.webp"
    );

    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(onSaved).toHaveBeenCalledWith("https://cdn.example.com/avize.webp");
  });

  it("saves a relative public/assets path directly and resolves its preview", () => {
    const onSaved = vi.fn();
    render(
      <AdminImageModal
        open={true}
        mode="add"
        productSlug="avize"
        onSaved={onSaved}
      />
    );

    const input = screen.getByTestId("admin-image-url-input");
    fireEvent.change(input, {
      target: { value: "avize/main.webp" },
    });

    const preview = screen.getByTestId("admin-image-preview");
    expect(preview).toHaveAttribute("src", "/assets/avize/main.webp");

    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(onSaved).toHaveBeenCalledWith("avize/main.webp");
  });

  it("prefills initialImage in edit mode and allows updating it", () => {
    const onSaved = vi.fn();
    render(
      <AdminImageModal
        open={true}
        mode="edit"
        initialImage="eski-urun/kapak.webp"
        productSlug="eski-urun"
        onSaved={onSaved}
      />
    );

    expect(screen.getByText("Görseli düzenle")).toBeInTheDocument();
    const input = screen.getByTestId("admin-image-url-input");
    expect(input).toHaveValue("eski-urun/kapak.webp");

    fireEvent.change(input, {
      target: { value: "https://cdn.example.com/yeni.webp" },
    });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(onSaved).toHaveBeenCalledWith("https://cdn.example.com/yeni.webp");
  });

  it("shows validation errors for empty, javascript:, or path traversal values without calling onSaved", () => {
    const onSaved = vi.fn();
    render(
      <AdminImageModal
        open={true}
        mode="add"
        productSlug="avize"
        onSaved={onSaved}
      />
    );

    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();

    const input = screen.getByTestId("admin-image-url-input");
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "../secret/file.webp" } });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("calls onClose on close button or Escape without calling onSaved", () => {
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(
      <AdminImageModal
        open={true}
        mode="add"
        productSlug="avize"
        onClose={onClose}
        onSaved={onSaved}
      />
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
